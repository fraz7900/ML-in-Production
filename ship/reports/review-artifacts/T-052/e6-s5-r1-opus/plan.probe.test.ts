// Fresh Opus, T-052 S5, question 6: the statements exactly as the step sends them (caught at the pool), on 5,000 calls of one
// pair and 100,000 of others, with empty and with full room-work tables. Then the whole pair, step by step.
import type { Pool } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { transact } from "@src/db.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseCallStep } from "@src/safety/erase/call-step.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia });
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

const big = (sql: string, values: unknown[] = []) => transact(suite.pool, (db) => db.query(sql, values), { statementTimeoutMs: 100_000 });

// Every statement of the step runs under EXPLAIN ANALYZE as well, in the step's own transaction, before it runs itself; deletes in a savepoint.
function explained(pool: Pool, plans: string[]): Pool {
  return { connect: async () => {
    const client = await pool.connect();
    const query = async (request: string | { text: string; values?: unknown[] }, values?: unknown[]) => {
      const text = typeof request === "string" ? request : request.text;
      const given = typeof request === "string" ? values : request.values;
      if (/^(SELECT c\.id|DELETE|SELECT 1)/.test(text)) {
        await client.query("SAVEPOINT look");
        const { rows } = await client.query(`EXPLAIN (ANALYZE, BUFFERS OFF, COSTS OFF, TIMING OFF) ${text}`, given);
        plans.push(`${text.slice(0, 40).replaceAll("\n", " ")}\n${rows.map((row) => row["QUERY PLAN"]).join("\n")}`);
        await client.query("ROLLBACK TO SAVEPOINT look");
      }
      return client.query(text, given);
    };
    return { query, release: (error?: Error) => client.release(error) };
  } } as unknown as Pool;
}

it("plans and times", async () => {
  const people = callPeople(app, suite.pool);
  const caller = await people.person();
  const seed = async (count: number) => {
    const callee = await people.person();
    const id = await people.enabled(caller, callee);
    await big(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      SELECT 'call_' || md5($1 || i), $1, $2, $3, 'ended', now(), now() + interval '1 minute' FROM generate_series(1, $4::int) i`,
    [id, caller.accountId, callee.accountId, count]);
    return id;
  };
  await seed(100_000);
  const heavy = await seed(5_000), second = await seed(5_000);
  await big(`INSERT INTO call_participants (call_id, account_id, identity) SELECT c.id, a, md5(c.id || a)
    FROM calls c CROSS JOIN unnest(ARRAY[c.caller, c.callee]) a`);
  await suite.pool.query("ANALYZE");
  await suite.pool.query("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = ANY($1)", [[heavy, second]]);
  await suite.pool.query("UPDATE erase_line SET line = now() - interval '48 hours'");
  const show = async (title: string, id: string) => {
    const plans: string[] = [];
    const answer = await eraseCallStep(explained(suite.pool, plans), id).catch((error: { code?: string }) => `THROWN ${error.code ?? "no code"}`);
    console.log(`PLAN ${title}: ${JSON.stringify(answer)}\n${plans.join("\n\n")}\n`);
  };
  const drain = async (title: string, id: string, most = 200) => {
    const times: number[] = [], words = new Map<string, number>();
    for (let n = 0; n < most; n++) {
      const began = performance.now();
      const status = await eraseCallStep(suite.pool, id).then((one) => one.status, (error: { code?: string }) => `THROWN ${error.code ?? "no code"}`);
      times.push(performance.now() - began);
      words.set(status, (words.get(status) ?? 0) + 1);
      if (status !== "deleted_batch") break;
    }
    const sorted = times.toSorted((a, b) => a - b);
    console.log(`NOTE ${title}: ${times.length} runs, median ${sorted[times.length >> 1]!.toFixed(1)} ms, longest ${sorted.at(-1)!.toFixed(1)} ms, all ${times.reduce((a, b) => a + b, 0).toFixed(0)} ms, ${JSON.stringify([...words])}`);
  };
  await show("empty room tables", heavy);
  await drain("5,000 calls, empty room tables", heavy);

  // LiveKit was unreachable for long: 20,000 webhooks wait, and 20,000 clean-ups of other calls and 4,000 of this pair's.
  await big(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid)
    SELECT 'EV_' || i, 'room_started', 1, 'call_other_' || i, 'RM_' || i FROM generate_series(1, 20000) i`);
  await big(`INSERT INTO room_cleanup (call_id) (SELECT id FROM calls WHERE friendship_id NOT IN ($1, $2) LIMIT 20000)`, [heavy, second]);
  await big(`INSERT INTO room_cleanup (call_id) (SELECT id FROM calls WHERE friendship_id = $1 ORDER BY id LIMIT 4000)`, [second]);
  await drain("full room tables, before ANALYZE", second, 5);
  await suite.pool.query("ANALYZE");
  await show("full room tables", second);
  await drain("1,000 free calls behind 4,000 that wait, full room tables", second);
  expect((await suite.pool.query("SELECT 1 FROM calls WHERE friendship_id = $1", [second])).rowCount).toBe(4_000);
}, 200_000);
