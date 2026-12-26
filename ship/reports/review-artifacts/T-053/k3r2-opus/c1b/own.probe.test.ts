// Round 2, fresh Opus, K3c1b: moments between lookup, locks and commit that the builder's tests do not have, over HTTP.
import { randomUUID } from "node:crypto";

import { INVITATION_HEADER } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "@src/app.js";
import { createInvitation } from "@src/auth/invitations.js";
import { lockAccountForStatus } from "@src/db.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { closeForPerson, makeInvitation } from "@src/staff/codes.js";
import { lift, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";
import { pause, sha, world, type World } from "./base.js";

let w: World;
let gated: ReturnType<typeof buildApp>;
const gatedLogs: string[] = [];
beforeAll(async () => {
  w = await world();
  gated = buildApp({ config: { ...w.suite.config, INVITATION_REQUIRED: true }, redisPrefix: w.suite.redisPrefix, media: idleMedia,
    maintenance: false, log: (line: string) => { gatedLogs.push(line); } });
  await gated.ready();
}, 60_000);
afterAll(async () => { await gated?.close(); await w?.close(); }, 30_000);

const code = async (after: string) => {
  const made = await makeInvitation(w.services, "s1", { days: 14, after });
  if (made.answer !== "done") throw new Error(made.answer);
  return made.code as string;
};
let n = 0;
const post = async (invitation: string | undefined, phone: string = randomUUID(), handle = `own_${++n}`) => {
  const reply = await gated.inject({ method: "POST", url: "/v1/accounts",
    headers: invitation === undefined ? {} : { [INVITATION_HEADER]: invitation },
    payload: { installId: phone, handle, clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
  return { status: reply.statusCode, body: reply.json<Record<string, string>>(), headers: reply.headers };
};
const lost = async () => {
  const who = await w.people.person();
  expect((await closeForPerson(w.services, "s1", who.accountId)).answer).toBe("done");
  return who;
};
const waiting = async () => (await w.sql(`SELECT count(*)::int AS n FROM pg_locks l JOIN pg_stat_activity a USING (pid)
  WHERE a.datname = current_database() AND l.locktype = 'advisory' AND NOT l.granted`))[0].n as number;
async function held<T>(id: string, start: () => Promise<T>, during: () => Promise<void>, waiters = 1): Promise<T> {
  const db = await w.suite.pool.connect();
  try {
    await db.query("BEGIN");
    await lockAccountForStatus(db, id);
    const out = start();
    await expect.poll(waiting, { timeout: 4_000 }).toBeGreaterThanOrEqual(waiters);
    await during();
    await db.query("COMMIT");
    return await out;
  } finally { await db.query("ROLLBACK"); db.release(); }
}
const lineOf = async (id: string) => (await w.sql("SELECT line_id, status FROM accounts WHERE id = $1", [id]))[0];

it("a linked code while the same phone registers with a plain code", async () => {
  const old = await lost();
  const linked = await code(old.accountId);
  const plain = await createInvitation(w.suite.pool, 3600);
  const phone = randomUUID();
  let ordinary: Awaited<ReturnType<typeof post>> | undefined;
  const out = await held(old.accountId, () => post(linked, phone), async () => { ordinary = await post(plain, phone); });
  const again = await post(linked, phone);
  process.stdout.write(`SAMEPHONE ordinary ${ordinary!.status}; linked ${out.status} ${JSON.stringify(out.body)}; again ${again.status} ${again.body.code ?? ""} line ${JSON.stringify(await lineOf(again.body.accountId ?? ""))} old line ${JSON.stringify(await lineOf(old.accountId))}\n`);
});

it("a block over HTTP that waits for the newest account while the code is used, both orders", async () => {
  const seen: string[] = [];
  for (let round = 0; round < 12; round++) {
    const old = await lost();
    const [a, b] = [await code(old.accountId), await code(old.accountId)];
    const second = (await post(a)).body as unknown as Person;
    const other = await w.people.person();
    await w.profile(second, other);
    expect((await closeForPerson(w.services, "s1", second.accountId)).answer).toBe("done");
    const target = round % 3 === 0 ? old : second;
    const [used, blocked] = await Promise.all([pause(round % 4).then(() => post(b)), pause((round * 7) % 5).then(() => w.people.block(other, target))]);
    const third = used.body as unknown as Person;
    await w.profile(third);
    const asks = await w.people.send("POST", "/v1/friend-requests", third, { to: other.accountId, introPromptId: "new_here" });
    seen.push(`${used.status}/${blocked.statusCode}/${asks.statusCode}`);
  }
  process.stdout.write(`BLOCKRACE ${seen.join(" ")}\n`);
  expect(seen.every((one) => /^201\/(204\/404|404\/201)$/.test(one))).toBe(true);
});

it("newest account suspended, deleted by its person, then lifted: refused until the lift, then carried", async () => {
  const old = await lost();
  const [a, b] = [await code(old.accountId), await code(old.accountId)];
  const second = (await post(a)).body as unknown as Person;
  const other = await w.people.person();
  await w.profile(second, other);
  expect((await w.people.block(other, second)).statusCode).toBe(204);
  expect((await suspend(w.services, "s1", second.accountId, { reason: "rules", until: "until_lifted" })).answer).toBe("done");
  const barred = await post(b);
  const wrong = await post("0123456789ABCDEF");
  expect([barred.status, barred.body]).toEqual([wrong.status, wrong.body]);
  const removed = await w.people.send("DELETE", "/v1/account", second);
  const still = await post(b);
  const lifted = await lift(w.services, "s1", second.accountId).catch((error: Error) => ({ answer: error.message }));
  const after = await post(b);
  const blocks = await w.sql("SELECT 1 FROM blocks WHERE target = $1", [after.body.accountId]);
  process.stdout.write(`DELETEDBARRED delete ${removed.statusCode}; still ${still.status}; lift ${JSON.stringify(lifted)}; after ${after.status}; blocks ${blocks.length}\n`);
  expect([still.status, after.status, blocks.length]).toEqual([403, 201, 1]);
});

it("answers, times and logs of every kind of code over HTTP", async () => {
  const old = await lost();
  const [a, barredCode] = [await code(old.accountId), await code(old.accountId)];
  const second = (await post(a)).body as unknown as Person;
  await suspend(w.services, "s1", second.accountId, { reason: "rules", until: "until_lifted" });
  const livingOld = await lost();
  const [c, livingCode] = [await code(livingOld.accountId), await code(livingOld.accountId)];
  await post(c);
  const times: Record<string, number[]> = {};
  const answers: Record<string, Set<string>> = {};
  const secrets = [a, barredCode, c, livingCode, old.accountId, second.accountId, livingOld.accountId];
  const ask = async (kind: string, invitation: string | undefined) => {
    if (invitation) secrets.push(invitation);
    const from = performance.now();
    const out = await post(invitation);
    (times[kind] ??= []).push(performance.now() - from);
    const { accountId: _a, sessionToken: _s, handle: _h, expiresAt: _e, ...rest } = out.body;
    (answers[kind] ??= new Set()).add(`${out.status} ${JSON.stringify(rest)} ${Object.keys(out.headers).filter((k) => k !== "date").sort().join(",")}`);
  };
  for (let round = 0; round < 25; round++) {
    const expired = await createInvitation(w.suite.pool, 0.001);
    const expiredLinked = await code((await lost()).accountId);
    await w.sql("UPDATE invitations SET created_at = created_at - interval '40 days', expires_at = expires_at - interval '30 days' WHERE code_hash = $1", [sha(expiredLinked)]);
    await ask("none", undefined);
    await ask("malformed", "nope");
    await ask("wrong", `${String(round).padStart(4, "0")}456789ABCDEF`);
    await ask("used", a);
    await ask("expired", expired);
    await ask("expired linked", expiredLinked);
    await ask("newest barred", barredCode);
    await ask("newest living", livingCode);
    await ask("good plain", await createInvitation(w.suite.pool, 3600));
    await ask("good linked", await code((await lost()).accountId));
  }
  const middle = (list: number[]) => [...list].sort((x, y) => x - y)[list.length >> 1]!.toFixed(1);
  for (const kind of Object.keys(times)) process.stdout.write(`KIND ${kind}: median ${middle(times[kind]!)} ms; ${[...answers[kind]!].join(" || ")}\n`);
  const text = [...gatedLogs, ...w.logs].join("\n");
  const leaked = secrets.filter((one) => text.includes(one) || text.includes(sha(one)));
  process.stdout.write(`LOG ${gatedLogs.length} lines, leaked ${leaked.length}\n`);
  expect(leaked).toEqual([]);
  const refusals = new Set(Object.entries(answers).filter(([kind]) => !kind.startsWith("good")).flatMap(([, set]) => [...set]));
  expect(refusals.size).toBe(1);
});

it("a closing during a call while the server is down: the call ends when a server starts", async () => {
  const call = await w.people.friendCall("accepted");
  await w.app.close();
  expect((await closeForPerson(w.services, "s1", call.caller.accountId)).answer).toBe("done");
  const state = async () => (await w.sql("SELECT state FROM calls WHERE id = $1", [call.id]))[0].state as string;
  const down = await state();
  const next = buildApp({ config: { ...w.suite.config }, redisPrefix: w.suite.redisPrefix, media: idleMedia, maintenance: true, log: () => undefined });
  await next.ready();
  const from = Date.now();
  try {
    await expect.poll(state, { timeout: 15_000, interval: 50 }).toBe("ended");
    process.stdout.write(`DOWN while down ${down}; ended ${Date.now() - from} ms after start\n`);
  } finally { await next.close(); }
});
