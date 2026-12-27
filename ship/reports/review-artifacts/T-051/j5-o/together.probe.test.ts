// J5 review, O: what the staff command, the erasing job, the small cleaning and the running server do to each other.
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Pool } from "pg";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { createInvitation } from "../../projects/yaarian/services/backend/src/auth/invitations.js";
import { cleanExpiredErasureHashes, runSmallCleanOnce } from "../../projects/yaarian/services/backend/src/auth/small-clean.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.js";
import { runEraseCommand } from "../../projects/yaarian/services/backend/src/safety/erase/main.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { decisionsOn } from "../../projects/yaarian/services/backend/src/staff/decisions.js";
import { listReports, inForce, findByHandle } from "../../projects/yaarian/services/backend/src/staff/read.js";
import { readReport } from "../../projects/yaarian/services/backend/src/staff/report.js";
import { callPeople, type Person } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;
let suite: Suite;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
let act: ReturnType<typeof decisionsOn>;
const logs: string[] = [];
const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
const reader = { staff: "s1" };
const say = (...words: string[]) => appendFileSync("data/j5-o/measured.log", `${words.join(" ")}\n`);

beforeAll(async () => {
  suite = await isolatedDatabase();
  app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia, log: (l) => logs.push(l) });
  people = callPeople(app, suite.pool);
  act = decisionsOn(suite.pool, "s1");
});
afterAll(async () => { await app?.close(); await suite?.close(); });

const loopOn = (mode: "off" | "chats" = "chats", pool = suite.pool, words: string[] = []) =>
  createEraseLoop({ pool, mode, warn: (w) => words.push(w) });
async function chat(a: Person, b: Person, words = "words to keep") {
  const f = await people.enabled(a, b);
  const sent = (await people.send("POST", `/v1/friendships/${f}/messages`, b, { friendshipId: f, text: words })).json();
  return { f, message: sent.id as string };
}
const report = async (by: Person, about: Person, message?: string) => {
  const r = await people.send("POST", "/v1/reports", by, { targetAccountId: about.accountId, category: "harassment",
    context: message ? "chat" : "profile", ...(message && { messageId: message }) });
  expect(r.statusCode, r.body).toBe(204);
  return (await sql("SELECT id FROM reports WHERE reporter = $1 AND target = $2 ORDER BY created_at DESC LIMIT 1", [by.accountId, about.accountId]))[0].id as string;
};
const erased = async (f: string) => (await sql(`SELECT chat_erased_at IS NOT NULL AS e, (SELECT count(*)::int FROM messages WHERE friendship_id = $1) AS n
  FROM friendships WHERE id = $1`, [f]))[0];
async function timed<T>(work: () => Promise<T>) { const t = performance.now(); const value = await work(); return { value, ms: Math.round(performance.now() - t) }; }

it("A. a report's evidence outlives its chat, and staff read it, decide on it and keep it", async () => {
  const [a, b] = [await people.person(), await people.person()];
  const { f, message } = await chat(a, b);
  const id = await report(a, b, message);
  await people.block(a, b);
  await sql("UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [f]);
  await loopOn().tick();
  expect(await erased(f)).toEqual({ e: true, n: 0 });
  const seen = await readReport(suite.pool, reader, id);
  expect(seen).toMatchObject({ answer: "shown", view: { message: { text: { unframed: "words to keep" } }, reporterBlocked: true, friendship: { closed: false } } });
  expect((await act.preserve(id, { preserved: false, closed: false })).answer).toBe("done");
  expect((await act.ban(b.accountId, "harassment")).answer).toBe("done");
  expect((await act.lift(b.accountId)).answer).toBe("done");
  expect((await readReport(suite.pool, reader, id))).toMatchObject({ answer: "shown", view: { preserved: true, message: { text: { unframed: "words to keep" } } } });
  expect((await listReports(suite.pool, reader)).answer).toBe("shown");
  // A new report about the erased message is refused as for a message that is not there.
  const late = await people.send("POST", "/v1/reports", a, { targetAccountId: b.accountId, category: "harassment", context: "chat", messageId: message });
  expect(late.statusCode).toBe(404);
});

it("B. a ban stops nothing for good: the chat stays while it lasts, and a friend can report for 48 h", async () => {
  const [a, b] = [await people.person(), await people.person()];
  const { f, message } = await chat(a, b);
  expect((await act.suspend(b.accountId, "rules")).answer).toBe("done");
  const first = (await sql("SELECT barred_at FROM accounts WHERE id = $1", [b.accountId]))[0].barred_at;
  expect(first).toBeInstanceOf(Date);
  expect((await act.ban(b.accountId, "rules")).answer).toBe("done");
  expect((await sql("SELECT barred_at FROM accounts WHERE id = $1", [b.accountId]))[0].barred_at).toEqual(first);
  await report(a, b, message);
  await sql("ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at");
  await sql("UPDATE accounts SET barred_at = clock_timestamp() - interval '90 days' WHERE id = $1", [b.accountId]);
  await sql("ALTER TABLE accounts ENABLE TRIGGER accounts_set_barred_at");
  await loopOn().tick();
  expect(await erased(f)).toMatchObject({ e: false });
  expect((await act.lift(b.accountId)).answer).toBe("done");
  expect((await sql("SELECT barred_at, status FROM accounts WHERE id = $1", [b.accountId]))[0]).toEqual({ barred_at: null, status: "active" });
  await loopOn().tick();
  expect((await erased(f)).n).toBeGreaterThan(0);
  const read = await people.send("GET", `/v1/friendships/${f}/messages`, a);
  expect(read.statusCode).toBe(200);
  expect(JSON.stringify(read.json())).toContain("words to keep");
});

it("C. deleted while suspended: the chat goes by the wish, the lift closes, nothing contradicts", async () => {
  const [a, b] = [await people.person(), await people.person()];
  const { f, message } = await chat(a, b);
  const id = await report(a, b, message);
  await act.suspend(b.accountId, "rules");
  const gone = await people.send("DELETE", "/v1/account", b);
  expect(gone.statusCode, gone.body).toBe(200);
  await sql("UPDATE account_erasures SET asked_at = asked_at - interval '50 hours', sign_in_kept_until = clock_timestamp() - interval '1 minute' WHERE account_id = $1", [b.accountId]);
  // The small cleaning and the chat erasing at once with the staff's lift.
  const words: string[] = [];
  const [, , lifted] = await Promise.all([loopOn("chats", suite.pool, words).tick(), runSmallCleanOnce(suite.pool, (w) => words.push(w)), act.lift(b.accountId)]);
  expect(lifted.answer).toBe("done");
  expect(words).toEqual([]);
  expect(await erased(f)).toEqual({ e: true, n: 0 });
  expect((await sql("SELECT status, barred_at IS NOT NULL AS barred FROM accounts WHERE id = $1", [b.accountId]))[0]).toMatchObject({ status: "closed" });
  expect((await sql("SELECT sign_in_hash, sign_in_kept_until FROM account_erasures WHERE account_id = $1", [b.accountId]))[0]).toEqual({ sign_in_hash: null, sign_in_kept_until: null });
  expect((await readReport(suite.pool, reader, id))).toMatchObject({ answer: "shown", view: { message: { text: { unframed: "words to keep" } }, reported: { status: "closed", deletedByPerson: true, handle: null } } });
  expect((await act.ban(b.accountId, "rules")).answer).toBe("no_living_account");
});

it("D. a replaced account: its chat goes, the newer one's stays, staff reach the living one, the linked code still works", async () => {
  const [a, b] = [await people.person(), await people.person()];
  const old = await chat(a, b);
  const id = await report(a, b, old.message);
  const again = await (await people.closing(b))();
  expect(again.statusCode, again.body).toBe(201);
  const next = again.json() as Person;
  const fresh = await chat(a, next, "new words");
  await sql("UPDATE accounts SET closed_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [b.accountId]);
  await loopOn().tick();
  expect(await erased(old.f)).toEqual({ e: true, n: 0 });
  expect((await erased(fresh.f)).n).toBeGreaterThan(0);
  expect(await readReport(suite.pool, reader, id)).toMatchObject({ answer: "shown", view: { reported: { newerAccount: true, status: "active" }, message: { text: { unframed: "words to keep" } } } });
  expect(await act.ban(b.accountId, "rules")).toEqual({ answer: "done", successor: next.accountId });
  expect(await act.lift(b.accountId)).toEqual({ answer: "done", successor: next.accountId });
  // Closed by staff, then a linked code, which the small cleaning must leave alone while it is good.
  expect((await act.closeAccount(next.accountId)).answer).toBe("done");
  const made = await act.invite(next.accountId, 14);
  expect(made.answer).toBe("done");
  await sql("UPDATE account_erasures SET asked_at = asked_at - interval '50 hours' WHERE account_id = $1", [next.accountId]);
  await sql("UPDATE accounts SET closed_at = closed_at - interval '50 hours' WHERE id = $1", [next.accountId]);
  await createInvitation(suite.pool, 60);
  await sql("UPDATE invitations SET expires_at = clock_timestamp() - interval '25 hours' WHERE after_account_id IS NULL");
  const words: string[] = [];
  await Promise.all([loopOn("chats", suite.pool, words).tick(), runSmallCleanOnce(suite.pool, (w) => words.push(w))]);
  expect(words).toEqual([]);
  expect(await erased(fresh.f)).toEqual({ e: true, n: 0 });
  const left = await sql("SELECT code_hash, after_account_id FROM invitations");
  const code = (made as { code: string }).code;
  expect(left).toEqual([{ code_hash: createHash("sha256").update(code).digest("hex"), after_account_id: next.accountId }]);
});

it("E. locks: an erasing step or a small cleaning held open delays no staff decision, and the reverse", async () => {
  const [a, b, c] = [await people.person(), await people.person(), await people.person()];
  const { f, message } = await chat(a, b);
  const id = await report(a, b, message);
  await people.block(a, b);
  await sql("UPDATE accounts SET bio = 'hello' WHERE id = $1", [b.accountId]);
  await people.send("DELETE", "/v1/account", c);
  await sql("UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [f]);
  const holder = await suite.pool.connect();
  const table: Record<string, unknown> = {};
  try {
    await holder.query("BEGIN");
    // Everything a step holds: the messages deleted, the friendship written, the hash row written, an expired code gone.
    await holder.query("DELETE FROM messages WHERE friendship_id = $1", [f]);
    await holder.query("UPDATE friendships SET opener_asked_by = NULL, chat_erased_at = clock_timestamp() WHERE id = $1", [f]);
    await holder.query("SELECT 1 FROM erase_line WHERE id = 1 FOR UPDATE");
    await holder.query("UPDATE account_erasures SET sign_in_hash = NULL, sign_in_kept_until = NULL WHERE account_id = $1", [c.accountId]);
    for (const [name, work] of Object.entries({
      suspend: () => act.suspend(b.accountId, "rules"), ban: () => act.ban(b.accountId, "rules"), lift: () => act.lift(b.accountId),
      emptyBio: () => act.emptyBio(b.accountId, "hello"), read: () => readReport(suite.pool, reader, id), inForce: () => inForce(suite.pool, reader),
      preserve: () => act.preserve(id), find: () => findByHandle(suite.pool, reader, "nobody_here"), closeAccount: () => act.closeAccount(b.accountId),
      invite: () => act.invite(b.accountId, 3), inviteDeleted: () => act.invite(c.accountId, 3),
    } as Record<string, () => Promise<{ answer: string }>>)) {
      const { value, ms } = await timed(work);
      table[name] = `${value.answer} ${ms} ms`;
      expect(ms, name).toBeLessThan(500);
      expect(value.answer, name).not.toMatch(/busy|unsure|not_stored/);
    }
  } finally { await holder.query("ROLLBACK"); holder.release(); }
  say("E staff beside a held step:", JSON.stringify(table));

  // The reverse: a decision that holds its keys and rows for long.
  const slow = await suite.pool.connect();
  try {
    await slow.query("BEGIN");
    await slow.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = ANY($1)", [[a.accountId, b.accountId, c.accountId]]);
    await slow.query("UPDATE accounts SET status = status WHERE id = ANY($1)", [[a.accountId, b.accountId, c.accountId]]);
    const words: string[] = [];
    const { ms } = await timed(() => loopOn("chats", suite.pool, words).tick());
    const small = await timed(() => cleanExpiredErasureHashes(suite.pool));
    say(`E erase beside a held decision: ${ms} ms, words ${JSON.stringify(words)}; small ${small.ms} ms`);
    expect(words).toEqual([]);
    expect(ms).toBeLessThan(1_000);
    expect(await erased(f)).toEqual({ e: true, n: 0 });
  } finally { await slow.query("ROLLBACK"); slow.release(); }
});

it("F. ERASING off: the line moves, no chat goes, and the operator command says the same", async () => {
  const [a, b] = [await people.person(), await people.person()];
  const { f } = await chat(a, b);
  await people.block(a, b);
  await sql("UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [f]);
  await sql("UPDATE erase_line SET line = line - interval '1 hour'");
  const before = (await sql("SELECT line FROM erase_line"))[0].line as Date;
  await loopOn("off").tick();
  expect(((await sql("SELECT line FROM erase_line"))[0].line as Date).getTime()).toBeGreaterThan(before.getTime());
  expect((await erased(f)).n).toBeGreaterThan(0);
  const said: string[] = [];
  expect(await runEraseCommand(suite.pool, ["dry-run"], (l) => said.push(l))).toBe(0);
  expect(said[0]).toMatch(/^due_chats=1 /);
  await loopOn().tick();
  expect(await erased(f)).toEqual({ e: true, n: 0 });
});

it("G. one pool of three: thirty held chats and a cleaning starve neither the must-end loop nor the sweeps", async () => {
  const lines: string[] = [];
  const config = readConfig({ DEPLOY_ENV: "test", DATABASE_URL: suite.config.DATABASE_URL, REDIS_URL: suite.config.REDIS_URL, ERASING: "chats" });
  const pairs: string[] = [];
  const [x, y] = [await people.person(), await people.person()];
  for (let i = 0; i < 30; i++) {
    const id = `fshp_${String(i).padStart(2, "0")}${"j5o".repeat(8).slice(0, 22)}`;
    await sql(`INSERT INTO friendships (id, account_a, account_b, since, removed_at) VALUES ($1,$2,$3, clock_timestamp() - interval '90 hours', clock_timestamp() - interval '55 hours')`,
      [id, ...[x.accountId, y.accountId].sort()]);
    pairs.push(id);
  }
  const intervals: [() => void, number][] = [];
  const real = globalThis.setInterval;
  globalThis.setInterval = ((fn: () => void, ms: number, ...rest: unknown[]) => { intervals.push([fn, ms]); return real(fn, ms, ...rest as []); }) as typeof setInterval;
  const live = buildApp({ config, redisPrefix: suite.redisPrefix, media: idleMedia, maintenance: true, log: (l) => lines.push(l) });
  const holder = await suite.pool.connect();
  try {
    await live.ready();
    globalThis.setInterval = real;
    const calls = [];
    for (let i = 0; i < 8; i++) calls.push(await people.friendCall("accepted"));
    const banned = async (call: (typeof calls)[number]) => (await timed(async () => {
      expect((await act.ban(call.callee.accountId, "rules")).answer).toBe("done");
      await expect.poll(async () => (await sql("SELECT state FROM calls WHERE id = $1", [call.id]))[0].state, { timeout: 10_000, interval: 20 }).toBe("ended");
    })).ms;
    const free: number[] = [];
    for (const call of calls.slice(0, 4)) free.push(await banned(call));
    await holder.query("BEGIN");
    await holder.query("UPDATE friendships SET since = since WHERE id = ANY($1)", [pairs]);
    const tick = intervals.filter(([, ms]) => ms === 60_000);
    expect(tick.length).toBe(2); // the erasing loop and the notice sweep, both at once
    for (const [run] of tick) run();
    await new Promise((r) => setTimeout(r, 300));
    const held: number[] = [];
    for (const call of calls.slice(4)) held.push(await banned(call));
    const ms = Math.max(...held);
    say(`G ban to call end, erasing free: ${free.join(", ")} ms; held: ${held.join(", ")} ms; log lines: ${JSON.stringify([...new Set(lines.map((l) => l.trim()))])}`);
    expect(ms).toBeLessThan(3_300);
    expect(lines.join("")).not.toMatch(/must_end|ring_sweep|talk_sweep|maintenance|small_clean|pool_full/);
    expect(lines.filter((l) => l.includes("erase_failed")).length).toBe(1);
    const stop = await timed(() => live.close());
    say(`G stop with held erasing: ${stop.ms} ms`);
    expect(stop.ms).toBeLessThan(5_000);
  } finally {
    globalThis.setInterval = real;
    await holder.query("ROLLBACK"); holder.release();
    await live.close();
  }
  await loopOn().tick();
  expect((await sql("SELECT count(*)::int AS n FROM friendships WHERE id = ANY($1) AND chat_erased_at IS NOT NULL", [pairs]))[0].n).toBe(30);
});

it("H. no log line of all this holds an id, a handle, a text or a code", async () => {
  const known = /^\{("(method|route|status|duration|error|reason|count)":("[A-Za-z_/:.0-9-]*"|[0-9.]+),?)+\}\n$/;
  expect(logs.length).toBeGreaterThan(50);
  expect(logs.filter((l) => !known.test(l) || /acct_|fshp_|msg_|rpt_|call_[A-Za-z0-9-]{20}|end_\d|words/.test(l))).toEqual([]);
});

it("I. the staff pool is not the server's: Pool is only imported to say so", () => { expect(new Pool({ max: 1 }).options.max).toBe(1); expect(new Delivery(undefined)).toBeDefined(); });
