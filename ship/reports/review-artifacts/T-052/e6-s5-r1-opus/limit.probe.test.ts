// Fresh Opus, T-052 S5, question 5 and 6: how many reports of a pair's calls use up the one second, and does the next run
// fail the same way? Reports are written by SQL with the columns that the route writes; the calls too.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { newOpaqueId } from "@yaarian/shared";

import { buildApp } from "@src/app.js";
import { transact } from "@src/db.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseCallStep } from "@src/safety/erase/call-step.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

const big = <T>(run: Parameters<typeof transact<T>>[1]) => transact(suite.pool, run, { statementTimeoutMs: 200_000 });
export async function pairOf(calls: number) {
  const [caller, callee] = [await people.person(), await people.person()];
  const id = await people.enabled(caller, callee);
  const { rows } = await suite.pool.query<{ id: string }>(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
    SELECT 'call_' || md5($1 || i), $1, $2, $3, 'ended', now(), now() + interval '1 minute', now() FROM generate_series(1, $4::int) i RETURNING id`,
  [id, caller.accountId, callee.accountId, calls]);
  await suite.pool.query(`INSERT INTO call_participants (call_id, account_id, identity)
    SELECT c.id, a, md5(c.id || a) FROM calls c CROSS JOIN unnest(ARRAY[c.caller, c.callee]) a WHERE c.friendship_id = $1`, [id]);
  return { id, caller, callee, calls: rows.map((row) => row.id) };
}
// One real report first; the others are copies of its row with their own id.
async function reports(p: Awaited<ReturnType<typeof pairOf>>, each: number, preserved = false) {
  expect((await people.send("POST", "/v1/reports", p.callee,
    { callId: p.calls[0], targetAccountId: p.caller.accountId, context: "call", category: "other" })).statusCode).toBe(204);
  const { rows } = await suite.pool.query<{ row: Record<string, unknown> }>("SELECT to_jsonb(r) AS row FROM reports r WHERE call_id = $1", [p.calls[0]]);
  await big((db) => db.query(`INSERT INTO reports SELECT (jsonb_populate_record(NULL::reports, $1::jsonb ||
      jsonb_build_object('id', 'report_' || md5(c.id || i || $4), 'call_id', c.id, 'preserved', $5::boolean))).*
    FROM unnest($2::text[]) c(id) CROSS JOIN generate_series(1, $3::int) i`,
  [JSON.stringify(rows[0]!.row), p.calls, each, newOpaqueId("x"), preserved]));
  await suite.pool.query("ANALYZE reports");
}
async function over(id: string) {
  await suite.pool.query("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = $1", [id]);
  await suite.pool.query("UPDATE erase_line SET line = now() - interval '48 hours'");
}
async function run(id: string) {
  const began = performance.now();
  const answer = await eraseCallStep(suite.pool, id).catch((error: { code?: string; message: string }) => `THROWN ${error.code ?? "no code"} ${error.message}`);
  return { ms: Math.round(performance.now() - began), answer };
}
const left = async (id: string) => (await suite.pool.query("SELECT 1 FROM calls WHERE friendship_id = $1", [id])).rowCount;

it("time by number of reports for each call", async () => {
  for (const each of [20, 100, 300, 600]) {
    const p = await pairOf(50);
    if (each) await reports(p, each);
    await over(p.id);
    const tries = [await run(p.id), await run(p.id)];
    console.log(`NOTE ${each} reports for each of 50 calls: ${JSON.stringify(tries)} calls left ${await left(p.id)}`);
  }
}, 240_000);
