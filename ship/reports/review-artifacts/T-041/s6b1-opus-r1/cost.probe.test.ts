// Reviewer's probe: what the sweep costs each second with many old rows, and with many open requests and calls.
import { afterAll, beforeAll, expect, it } from "vitest";

import { Delivery } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/delivery.js";
import { isolatedDatabase } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/test-db.js";
import { sweepTalkRequests } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/talk/end.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
afterAll(async () => { await suite?.close(); }, 30_000);
const id = (kind: string, n: string) => `'${kind}_' || lpad((${n})::text, 22, '0')`;

async function requests(from: number, to: number, base: number, state: string, age: string) {
  // Asker base+n, asked base+100000+n; each asker once.
  await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at, expires_at, closed_at)
    SELECT ${id("treq", `${base}+n`)}, 'practice', ${id("acct", "n % 4000")}, ${id("acct", "4000 + n % 4000")}, 'en', 'practice_short', $1::text,
      gen_random_uuid()::text, now() - $2::interval, now() - $2::interval + interval '1 minute', CASE WHEN $1::text <> 'pending' THEN now() END
    FROM generate_series($3::int, $4::int) n`, state, age, from, to);
}
async function time(name: string, passes = 7) {
  await run("ANALYZE talk_requests"); await run("ANALYZE calls");
  const took: number[] = [];
  const text: string[] = [];
  const spy = { connect: async () => {
    const client = await suite.pool.connect();
    const query = client.query.bind(client) as (...a: unknown[]) => Promise<{ rowCount: number }>;
    return { query: async (q: { text: string } | string, v?: unknown[]) => {
      const sql = typeof q === "string" ? q : q.text;
      const from = performance.now();
      const got = await query(sql, v);
      if (sql.includes("due AS")) { took.push(performance.now() - from); text.push(`${got.rowCount}`); }
      return got;
    }, release: () => client.release() };
  } };
  for (let i = 0; i < passes; i += 1) await sweepTalkRequests({ pool: spy, delivery: new Delivery(undefined) } as never);
  console.log(`${name}: ms ${took.map((t) => t.toFixed(1)).join(" ")} | rows ${text.join(" ")}`);
  return Math.max(...took);
}

it("cost of one pass", async () => {
  await run(`INSERT INTO accounts (id, handle, declared_adult, terms_version, status, profile_set)
    SELECT ${id("acct", "n")}, 'h' || n, true, '2026-12-16', 'active', true FROM generate_series(0, 12000) n`);
  for (let i = 0; i < 20; i += 1) await requests(i * 5000 + 1, (i + 1) * 5000, 1_000_000, "expired", "3 hours");
  await time("100 000 ended requests, none open");
  // 1000 accepted calls of people without a request (8001 to 10000), and 100 000 ended ones.
  await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at, expires_at, closed_at)
    SELECT ${id("treq", "5000000+n")}, 'practice', ${id("acct", "8000+n")}, ${id("acct", "9000+n")}, 'en', 'practice_short', 'accepted',
      gen_random_uuid()::text, now() - interval '1 minute', now() + interval '1 minute', now() FROM generate_series(1, 1000) n`);
  await run(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at, accept_session_digest)
    SELECT ${id("call", "n")}, 'practice', ${id("treq", "5000000+n")}, ${id("acct", "8000+n")}, ${id("acct", "9000+n")}, 'accepted',
      now() - interval '1 minute', now(), now() + interval '20 minutes', repeat('a', 64) FROM generate_series(1, 1000) n`);
  await requests(1, 100, 2_000_000, "pending", "1 second");
  await time("+ 1000 running calls, 100 open requests");
  await requests(101, 1000, 2_000_000, "pending", "1 second");
  const thousand = await time("+ 1000 running calls, 1000 open requests");
  await requests(1001, 3900, 2_000_000, "pending", "2 minutes");
  await time("the same and 2900 run-out ones at once", 31);
  const { rows } = await run("SELECT count(*)::int AS n FROM talk_requests WHERE status = 'pending' AND expires_at < clock_timestamp()");
  console.log("left over:", rows[0].n);
  expect(thousand).toBeLessThan(12_000);
});
