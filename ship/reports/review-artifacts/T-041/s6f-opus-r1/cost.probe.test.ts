// What one pass costs, by what is stored. All in an own schema, dropped at the end.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { PoolClient } from "pg";

import { PairLockScenario } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";
import { readFileSync } from "node:fs";

const SOURCE = readFileSync("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/src/talk/retention.ts", "utf8");
const SQL = /DELETE_SQL = `([^`]+)`/.exec(SOURCE)![1]!;
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
let db: PoolClient;
let a = "";
let b = "";

beforeAll(async () => {
  suite = await isolatedDatabase();
  s = new PairLockScenario(suite);
  [a, b] = (await s.users(2)).map((user) => user.accountId) as [string, string];
  db = await suite.pool.connect();
  await db.query("SET jit = off"); // as in production; a URL with its own options loses it
  await db.query("SET statement_timeout = 0");
  await db.query("ALTER TABLE talk_requests SET (autovacuum_enabled = false); ALTER TABLE calls SET (autovacuum_enabled = false)");
});
afterAll(async () => { db?.release(); await s?.finish(); await suite?.close(); });

// `count` rows ended evenly between `from` and `to` hours ago.
async function requests(first: number, count: number, from: number, to: number, status = "declined") {
  await db.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key,
      created_at, expires_at, closed_at)
    SELECT 'treq_' || lpad(n::text, 22, '0'), 'practice', $1, $2, 'en', 'practice_short', $3, gen_random_uuid()::text,
      at, at + interval '1 minute', at FROM (SELECT n, now() - ($4 + ($5::float8 - $4) * (n - $6) / $7) * interval '1 hour' AS at
      FROM generate_series($6::int, $6::int + $7::int - 1) AS n) AS x`, [a, b, status, from, to, first, count]);
}
async function callsFor(first: number, count: number) {
  await db.query(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at,
      ended_at, end_kind)
    SELECT 'call_' || substr(id, 6), 'practice', id, requester, recipient, 'ended', created_at, created_at,
      created_at + interval '30 minutes', created_at + interval '1 minute', 'hangup'
    FROM talk_requests WHERE id BETWEEN 'treq_' || lpad($1::text, 22, '0') AND 'treq_' || lpad($2::text, 22, '0')`,
  [first, first + count - 1]);
}
async function cost(label: string, hours = 24, runs = 15) {
  const times: number[] = [];
  let removed = 0;
  await db.query("BEGIN");
  for (let i = 0; i < runs; i += 1) {
    const begun = performance.now();
    removed += (await db.query(SQL, [hours, 100])).rowCount ?? 0;
    times.push(performance.now() - begun);
  }
  await db.query("ROLLBACK");
  times.sort((x, y) => x - y);
  const plan = (await db.query(`EXPLAIN ${SQL.replace("$1", `${hours}`).replace("$2", "100")}`)).rows
    .map((row) => row["QUERY PLAN"] as string).filter((line) => /Scan|Join|Loop|Limit|Aggregate|Hash|Material/.test(line))
    .map((line) => line.trim().replace(/\(cost.*rows=/, "rows=").replace(/ width.*/, "")).join(" ; ");
  console.log(`${label}: median ${times[Math.floor(runs / 2)]!.toFixed(1)} ms, worst ${times.at(-1)!.toFixed(1)} ms, removed ${removed}\n    ${plan}`);
}

it("measures", async () => {
  await requests(1, 100_000, 23.9, 0);
  await cost("100k kept, none due, no statistics");
  await db.query("ANALYZE talk_requests; ANALYZE calls");
  await cost("100k kept, none due, analysed");
  await requests(100_001, 100_000, 24 * 60, 0, "accepted");
  await callsFor(100_001, 100_000);
  await cost("+100k accepted with calls, statistics from before");
  await db.query("ANALYZE talk_requests; ANALYZE calls");
  await cost("+100k accepted with calls, analysed");
  // Statistics that expect a quarter to be due, while none is.
  await requests(300_001, 60_000, 60, 24.1);
  await db.query("ANALYZE talk_requests");
  await cost("60k more, due", 24);
  await db.query("DELETE FROM talk_requests WHERE status = 'declined' AND closed_at <= now() - interval '24 hours'");
  await cost("the 60k gone, statistics still expect them");
  await db.query("VACUUM ANALYZE talk_requests");
  await cost("after vacuum");
  await requests(400_001, 200_000, 24 * 120, 24 * 60, "accepted");
  await callsFor(400_001, 200_000);
  await db.query("ANALYZE talk_requests; ANALYZE calls");
  await cost("300k accepted with calls in all, 100k kept");
  expect(true).toBe(true);
}, 180_000);
