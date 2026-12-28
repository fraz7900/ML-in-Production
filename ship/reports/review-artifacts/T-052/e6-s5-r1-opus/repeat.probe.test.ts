// Fresh Opus, T-052 S5, question 5. R1: a batch whose reports need more than the second fails the same way at every try, and a
// smaller batch would pass (run with FAULT=batch10). R2: several short waits together reach the second and leave as 57014.
// R3: the clean-up of old reports in the opposite order, late. R4: many acts at once.
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { transact } from "@src/db.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseCallStep } from "@src/safety/erase/call-step.js";
import { deleteExpiredReports } from "@src/safety/routes.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

async function pairOf(calls: number, ended = true) {
  const [caller, callee] = [await people.person(), await people.person()];
  const id = await people.enabled(caller, callee);
  const { rows } = await suite.pool.query<{ id: string }>(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
    SELECT 'call_' || md5($1 || i), $1, $2, $3, 'ended', now(), now() + interval '1 minute', now() FROM generate_series(1, $4::int) i RETURNING id`,
  [id, caller.accountId, callee.accountId, calls]);
  if (ended) await over(id);
  return { id, caller, callee, calls: rows.map((row) => row.id).sort() };
}
type Pair = Awaited<ReturnType<typeof pairOf>>;
async function over(id: string) {
  await suite.pool.query("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = $1", [id]);
  await suite.pool.query("UPDATE erase_line SET line = now() - interval '48 hours'");
}
const report = (p: Pair, call: string) => people.send("POST", "/v1/reports", p.callee,
  { callId: call, targetAccountId: p.caller.accountId, context: "call", category: "other" });
async function run(id: string) {
  const began = performance.now();
  const answer = await eraseCallStep(suite.pool, id).catch((error: { code?: string; message: string }) => ({ status: `THROWN ${error.code ?? "no code"}`, deleted: 0 }));
  return { ms: Math.round(performance.now() - began), ...answer };
}
const left = async (id: string) => (await suite.pool.query("SELECT 1 FROM calls WHERE friendship_id = $1", [id])).rowCount;

it("R1 a batch with too many reports fails at every try", async () => {
  const p = await pairOf(50, false);
  expect((await report(p, p.calls[0]!)).statusCode).toBe(204);
  const { rows } = await suite.pool.query("SELECT to_jsonb(r) AS row FROM reports r WHERE call_id = $1", [p.calls[0]]);
  await transact(suite.pool, (db) => db.query(`INSERT INTO reports SELECT (jsonb_populate_record(NULL::reports, $1::jsonb ||
      jsonb_build_object('id', 'report_' || md5(c.id || i), 'call_id', c.id))).*
    FROM unnest($2::text[]) c(id) CROSS JOIN generate_series(1, 2400) i`, [JSON.stringify(rows[0]!.row), p.calls]), { statementTimeoutMs: 100_000 });
  await suite.pool.query("ANALYZE reports");
  await over(p.id);
  const tries = [];
  for (let n = 0; n < 3; n++) tries.push(await run(p.id));
  console.log(`NOTE R1 120,000 reports on 50 calls: ${JSON.stringify(tries)} calls left ${await left(p.id)}`);
  expect(tries.some((one) => one.status === "deleted_batch")).toBe(true);
}, 120_000);

it("R2 five short waits, each below the lock limit, use up the second", async () => {
  const p = await pairOf(6);
  // Six connections hold one call each; every one lets go 200 ms after the one before.
  const holders = await Promise.all(p.calls.map(async (id) => {
    const db = await suite.pool.connect();
    await db.query("BEGIN");
    await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [id]);
    return db;
  }));
  const letGo = holders.map((db, n) => new Promise<void>((resolve) => setTimeout(() => {
    void db.query("ROLLBACK").then(() => { db.release(); resolve(); });
  }, 200 * (n + 1))));
  const first = await run(p.id);
  await Promise.all(letGo);
  console.log(`NOTE R2 ${JSON.stringify(first)}, then ${JSON.stringify(await run(p.id))}`);
}, 30_000);

it.each([[0, 1], [1, 0]])("R3 the clean-up of old reports holds the report of call %i, then wants the one of call %i", async (held, wanted) => {
  const p = await pairOf(2, false), stranger = await pairOf(1, false);
  for (const [q, call] of [[p, p.calls[held]!], [stranger, stranger.calls[0]!], [p, p.calls[wanted]!]] as const) {
    expect((await report(q, call)).statusCode).toBe(204);
  }
  await over(p.id);
  await suite.pool.query("UPDATE reports SET retain_until = now() + interval '1 day'");
  await suite.pool.query("VACUUM FULL reports");
  for (const call of [p.calls[held], stranger.calls[0], p.calls[wanted]]) {
    await suite.pool.query("UPDATE reports SET retain_until = now() - interval '1 minute' WHERE call_id = $1", [call]);
  }
  const holder = await suite.pool.connect();
  await holder.query("BEGIN");
  await holder.query("SELECT 1 FROM reports WHERE call_id = $1 FOR UPDATE", [stranger.calls[0]]);
  const purge = deleteExpiredReports(suite.pool).catch((error: { code?: string }) => `THROWN ${error.code}`);
  await new Promise((resolve) => setTimeout(resolve, 100));
  const step = run(p.id);
  await new Promise((resolve) => setTimeout(resolve, 80));
  await holder.query("ROLLBACK");
  holder.release();
  const [one, two] = await Promise.all([step, purge]);
  console.log(`NOTE R3 holds ${held}: step ${JSON.stringify(one)}, purge ${two}, calls left ${await left(p.id)}`);
  expect([one.status, two]).toEqual(["deleted_batch", 3]);
}, 30_000);

it("R4 forty pairs, everything at once", async () => {
  const words: Record<string, number> = {};
  const note = (word: string) => { words[word] = (words[word] ?? 0) + 1; };
  for (let round = 0; round < 5; round++) {
    const pairs = await Promise.all(Array.from({ length: 8 }, () => pairOf(3, false)));
    for (const p of pairs) for (const call of p.calls) expect((await report(p, call)).statusCode).toBe(204);
    for (const p of pairs) await over(p.id);
    await suite.pool.query("UPDATE reports SET retain_until = now() - interval '1 minute' WHERE random() < 0.5");
    await Promise.all(pairs.flatMap((p, n) => [
      run(p.id).then(({ status }) => note(`step ${status}`)), run(p.id).then(({ status }) => note(`step ${status}`)),
      people.block(p.callee, p.caller).then(({ statusCode }) => note(`block ${statusCode}`)),
      report(p, p.calls[n % 3]!).then(({ statusCode }) => note(`report ${statusCode}`)),
      people.send("GET", `/v1/calls/${p.calls[0]}`, p.caller).then(({ statusCode }) => note(`read ${statusCode}`)),
      people.send("POST", `/v1/calls/${p.calls[1]}/token`, p.caller).then(({ statusCode }) => note(`token ${statusCode}`)),
      people.action(p.callee, p.calls[2]!, "end").then(({ statusCode }) => note(`end ${statusCode}`)),
      ...(n % 2 ? [people.send("DELETE", "/v1/account", p.caller).then(({ statusCode }) => note(`delete account ${statusCode}`))] : []),
      ...(n === 0 ? [deleteExpiredReports(suite.pool).then(() => note("purge"), (error: { code?: string }) => note(`purge ${error.code}`))] : []),
    ]));
    for (const p of pairs) {
      for (let n = 0; n < 5 && await left(p.id); n++) await run(p.id);
      expect(await left(p.id)).toBe(0);
    }
  }
  console.log(`NOTE R4 ${JSON.stringify(words)}`);
  expect(Object.keys(words).filter((word) => / 5\d\d| 40P01| 55P03|THROWN/.test(word))).toEqual([]);
}, 60_000);
