// Questions 2 to 4: what an outsider can tell, what a code that goes wrong leaves, a held handle, a deletion while suspended,
// lines with a barred account, the gate switched off, a filled database under 039.
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

import { INVITATION_HEADER } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "@src/app.js";
import { registrar } from "@src/auth/replace.js";
import { closeForPerson, makeInvitation } from "@src/staff/codes.js";
import { ban, lift, suspend } from "@src/staff/decide.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { sha, world, type World } from "./base.js";

const say = (line: string) => process.stdout.write(`${line}\n`);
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
const post = (invitation: string, handle = `out_${++n}`, phone: string = randomUUID()) => gated.inject({ method: "POST", url: "/v1/accounts",
  headers: { [INVITATION_HEADER]: invitation },
  payload: { installId: phone, handle, clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
const lost = async () => {
  const who = await w.people.person();
  expect((await closeForPerson(w.services, "s1", who.accountId)).answer).toBe("done");
  return who;
};
const codes = async () => (await w.sql("SELECT count(*)::int AS n FROM invitations"))[0].n as number;

it("answers and times of good, linked, refused, used, expired and wrong codes", async () => {
  const times: Record<string, number[]> = {};
  const answers: Record<string, Set<string>> = {};
  const ask = async (kind: string, invitation: string) => {
    const from = performance.now();
    const reply = await post(invitation);
    (times[kind] ??= []).push(performance.now() - from);
    const body = reply.json<Record<string, unknown>>();
    const headers = Object.keys(reply.headers).sort().join(",");
    (answers[kind] ??= new Set()).add(`${reply.statusCode} ${reply.statusCode < 300 ? Object.keys(body).join(",") : JSON.stringify(body)} [${headers}]`);
  };
  for (let round = 0; round < 25; round++) {
    const a = await lost();
    const [linked, second] = [await code(a.accountId), await code(a.accountId)];
    const plain = await code("nobody");
    const expired = await code("nobody");
    await w.sql("UPDATE invitations SET expires_at = now() - interval '1 second' WHERE code_hash = $1", [sha(expired)]);
    await ask("linked", linked);
    await ask("plain", plain);
    await ask("linked, line lives again", second);
    await ask("used linked", linked);
    await ask("expired", expired);
    await ask("wrong", "ABCDEFGHJKMNPQRS");
  }
  for (const [kind, list] of Object.entries(times)) {
    const sorted = [...list].sort((a, b) => a - b);
    say(`TIMES ${kind}: median ${sorted[12]!.toFixed(1)} ms, 80 % ${sorted[20]!.toFixed(1)} ms; ${[...answers[kind]!].join(" || ")}`);
  }
  expect([...answers["linked"]!]).toEqual([...answers["plain"]!]);
  expect([...answers["linked, line lives again"]!]).toEqual([...answers["wrong"]!]);
});

it("no code and no link in a log line or the staff log", async () => {
  const a = await lost();
  const linked = await code(a.accountId);
  await post(linked, "bad handle!");
  await post(linked);
  const text = [...gatedLogs, ...w.logs].join("\n");
  const staff = await w.sql("SELECT row_to_json(l)::text AS line FROM staff_log l WHERE action = 'invite'");
  say(`LOGS code in log: ${text.includes(linked)}, hash: ${text.includes(sha(linked))}, account: ${text.includes(a.accountId)}; invite line: ${staff.at(-1)!.line}`);
  expect([text.includes(linked), text.includes(sha(linked)), text.includes(a.accountId)]).toEqual([false, false, false]);
});

it("a handle held by a stranger: 409 and the code stays good; then the same answer again after a lost one", async () => {
  const stranger = await w.people.person();
  const a = await lost();
  const linked = await code(a.accountId);
  const phone = randomUUID();
  const before = await codes();
  const taken = await post(linked, stranger.handle, phone);
  expect([taken.statusCode, await codes()]).toEqual([409, before]);
  const good = await post(linked, "mine_again", phone);
  expect([good.statusCode, await codes()]).toEqual([201, before - 1]);
  // The answer was lost: the app sends the same once more, with the code that is gone.
  const again = await post(linked, "mine_again", phone);
  const rows = await w.sql("SELECT status FROM accounts WHERE line_id = (SELECT line_id FROM accounts WHERE id = $1) ORDER BY created_at", [a.accountId]);
  say(`LOST ANSWER: again ${again.statusCode}; line ${rows.map((row) => row.status).join(",")}`);
  expect(again.statusCode).toBe(201);
});

it("deleted while suspended or banned, then lifted; and what staff read of a line whose newest account is barred", async () => {
  for (const act of ["suspend", "ban"] as const) {
    const who = await w.people.person();
    const answer = act === "ban" ? await ban(w.services, "s1", who.accountId, { reason: "rules" })
      : await suspend(w.services, "s1", who.accountId, { reason: "rules", until: "until_lifted" });
    expect(answer.answer).toBe("done");
    expect((await w.people.send("DELETE", "/v1/account", who)).statusCode).toBe(200);
    const barred = (await makeInvitation(w.services, "s1", { days: 14, after: who.accountId })).answer;
    const closing = (await closeForPerson(w.services, "s1", who.accountId)).answer;
    await lift(w.services, "s1", who.accountId);
    const lifted = (await makeInvitation(w.services, "s1", { days: 14, after: who.accountId })).answer;
    say(`DELETED WHILE ${act}: code ${barred}, close ${closing}; after a lift: code ${lifted}`);
    expect([barred, closing, lifted]).toEqual(["barred", "barred", "done"]);
  }
  const old = await lost();
  const [first, second] = [await code(old.accountId), await code(old.accountId)];
  const next = await w.join(first);
  await suspend(w.services, "s1", next.accountId, { reason: "rules", until: "until_lifted" });
  const word = (await makeInvitation(w.services, "s1", { days: 14, after: old.accountId })).answer;
  const used = await w.join(second).then(() => "joined", (error: { status: number }) => String(error.status));
  say(`NEWEST OF THE LINE SUSPENDED: a code after the older one is answered ${word}; the second code gives ${used}`);
  expect(used).toBe("403");
  // The end of a suspension has passed, but the row still says suspended.
  const over = await w.people.person();
  await suspend(w.services, "s1", over.accountId, { reason: "rules", until: new Date(Date.now() + 1_500) });
  await new Promise((resolve) => setTimeout(resolve, 1_800));
  const status = (await w.sql("SELECT status FROM accounts WHERE id = $1", [over.accountId]))[0].status as string;
  say(`SUSPENSION RUN OUT: row ${status}, closeForPerson ${(await closeForPerson(w.services, "s1", over.accountId)).answer}`);
});

it("with the gate off a linked code is not looked at", async () => {
  const other = await w.people.person();
  const who = await w.people.person();
  await w.people.block(other, who);
  await closeForPerson(w.services, "s1", who.accountId);
  const linked = await code(who.accountId);
  const open = registrar({ ...w.services, config: { ...w.services.config, INVITATION_REQUIRED: false } });
  const out = await open({ installHash: sha(randomUUID()), handle: "gate_off", clientVersion: "2.0.0", termsVersion: "2026-12-16",
    closeAccount: undefined, invitation: linked }, new AbortController().signal);
  if (out.kind !== "created") throw new Error(out.kind);
  const blocks = await w.sql("SELECT 1 FROM blocks WHERE target = $1", [out.response.accountId]);
  say(`GATE OFF: blocks carried over ${blocks.length}, code still there ${(await w.sql("SELECT 1 FROM invitations WHERE code_hash = $1", [sha(linked)])).length}`);
});

it("039 on a filled database, and an unused code that names an account", async () => {
  const dir = new URL("../../../projects/yaarian/services/backend/migrations/", import.meta.url).pathname;
  const files = readdirSync(dir).sort();
  const db = await w.suite.pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("CREATE SCHEMA k3c_filled");
    await db.query("SET LOCAL search_path = k3c_filled");
    for (const file of files.filter((one) => one < "039")) await db.query(readFileSync(dir + file, "utf8"));
    await db.query(`INSERT INTO accounts (id, handle, terms_version, client_version, declared_adult, install_hash)
      SELECT 'acct_' || i, 'h' || i, '2026-12-16', '1.0.0', true, md5(i::text) || md5(i::text) FROM generate_series(1, 20000) i`);
    await db.query(`INSERT INTO invitations (code_hash, created_at, expires_at)
      SELECT md5(i::text) || md5(i::text), now(), now() + interval '1 day' FROM generate_series(1, 5000) i`);
    const from = performance.now();
    await db.query(readFileSync(`${dir}039_linked_invitations.sql`, "utf8"));
    const took = performance.now() - from;
    const kept = (await db.query("SELECT count(*)::int AS n FROM invitations WHERE after_account_id IS NULL")).rows[0].n as number;
    await db.query("INSERT INTO invitations (code_hash, expires_at, after_account_id) VALUES (repeat('a', 64), now() - interval '1 day', 'acct_7')");
    await db.query("SAVEPOINT s");
    const refused = await db.query("DELETE FROM accounts WHERE id = 'acct_7'").then(() => "deleted", (error: { code: string }) => error.code);
    await db.query("ROLLBACK TO s");
    say(`039: ${took.toFixed(0)} ms on 20000 accounts and 5000 codes, ${kept} kept; deleting an account named by an expired code: ${refused}`);
    expect(kept).toBe(5000);
  } finally {
    await db.query("ROLLBACK");
    db.release();
  }
});
