// Accepted requests stay as long as their calls, and nothing deletes calls. What does a pass with nothing to delete cost as they add up?
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, expect, it } from "vitest";
import type { PoolClient } from "pg";

import { PairLockScenario } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";

const SOURCE = readFileSync("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/src/talk/retention.ts", "utf8");
const SQL = /DELETE_SQL = `([^`]+)`/.exec(SOURCE)![1]!;
const STEP = 25_000;
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
let db: PoolClient;
let two: string[] = [];

beforeAll(async () => {
  suite = await isolatedDatabase();
  s = new PairLockScenario(suite);
  two = (await s.users(2)).map((user) => user.accountId);
  db = await suite.pool.connect();
  await db.query("SET jit = off; SET statement_timeout = 0");
  await db.query("SET session_replication_role = replica"); // no triggers and key checks while filling
});
afterAll(async () => { db?.release(true); await s?.finish(); await suite?.close(); });

async function requests(first: number, count: number, status: string, ago: string, spread: string) {
  await db.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key,
      created_at, expires_at, closed_at)
    SELECT 'treq_' || substr(md5(n::text), 1, 32), 'practice', $1, $2, 'en', 'practice_short', $3, gen_random_uuid()::text,
      at, at + interval '1 minute', at FROM (SELECT n, now() - $4::interval - random() * $5::interval AS at
      FROM generate_series($6::int, $6::int + $7::int - 1) AS n) AS x`, [...two, status, ago, spread, first, count]);
  if (status !== "accepted") return;
  await db.query(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at,
      ended_at, end_kind)
    SELECT 'call_' || substr(md5(n::text), 1, 32), 'practice', 'treq_' || substr(md5(n::text), 1, 32), $1, $2, 'ended', at, at,
      at + interval '30 minutes', at + interval '1 minute', 'hangup'
    FROM (SELECT n, now() - interval '30 days' AS at FROM generate_series($3::int, $3::int + $4::int - 1) AS n) AS x`,
  [...two, first, count]);
}
async function cost(label: string, runs = 25) {
  for (let i = 0; i < 10; i += 1) await db.query(SQL, [24, 100]); // the first ones write hint bits and read the disk
  const times: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const begun = performance.now();
    expect((await db.query(SQL, [24, 100])).rowCount).toBe(0);
    times.push(performance.now() - begun);
  }
  times.sort((x, y) => x - y);
  const plan = (await db.query(`EXPLAIN ${SQL.replace("$1", "24").replace("$2", "100")}`)).rows.map((row) => row["QUERY PLAN"].trim())
    .filter((line) => /Scan|Join/.test(line)).join(" ; ").replaceAll(/\(cost.*?\)/g, "");
  console.log(`${label}: median ${times[Math.floor(runs / 2)]!.toFixed(1)} ms, worst ${times.at(-1)!.toFixed(1)} ms\n   ${plan}`);
}

it("grows", async () => {
  await requests(1, 5_000, "declined", "0 hours", "23 hours");
  await db.query("ANALYZE talk_requests, calls");
  await cost("5k kept, no calls");
  let next = 1_000_001;
  for (const total of [100_000, 200_000, 300_000]) {
    for (; next < 1_000_001 + total; next += STEP) await requests(next, STEP, "accepted", "30 days", "300 days");
    await db.query("ANALYZE talk_requests, calls");
    await cost(`5k kept, ${total} accepted with their calls`);
  }
  await db.query("CREATE INDEX probe_closed ON talk_requests (closed_at) WHERE status NOT IN ('pending', 'accepted')");
  await cost("the same with a partial index on closed_at");
}, 150_000);
