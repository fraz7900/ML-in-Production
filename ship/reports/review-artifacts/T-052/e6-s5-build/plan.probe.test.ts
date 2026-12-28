import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { transact } from "@src/db.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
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

it("finds 50 calls with the existing index among 100,000 calls", async () => {
  const people = callPeople(app, suite.pool);
  const caller = await people.person();
  const seed = async (count: number) => {
    const callee = await people.person();
    const id = await people.enabled(caller, callee);
    await transact(suite.pool, async (db) => {
      await db.query("SET LOCAL statement_timeout = '60s'");
      await db.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
        SELECT 'call_' || md5($1 || i), $1, $2, $3, 'ended', now(), now() + interval '1 minute'
        FROM generate_series(1, $4::int) i`, [id, caller.accountId, callee.accountId, count]);
    }, { statementTimeoutMs: 60_000 });
    return id;
  };
  await seed(94_880);
  const heavy = await seed(5_000), small = await seed(120);
  await suite.pool.query("ANALYZE calls");
  for (const [count, id] of [[5_000, heavy], [120, small]] as const) {
    const { rows } = await suite.pool.query(`EXPLAIN (ANALYZE, BUFFERS) SELECT c.id FROM calls c
    WHERE c.friendship_id = $1 AND c.kind = 'friend' AND c.state IN ('ended', 'expired', 'declined', 'cancelled')
    AND NOT EXISTS (SELECT 1 FROM room_cleanup WHERE call_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM room_provisioning WHERE call_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM livekit_inbox WHERE room_name = c.id AND state = 'pending')
    ORDER BY c.id LIMIT $2 FOR UPDATE OF c`, [id, 50]);
    const plan = rows.map((row) => row["QUERY PLAN"]).join("\n");
    process.stdout.write(`PAIR ${count}\n${plan}\n`);
    expect(plan).toMatch(/Index Scan using calls_(pkey|friendship_id)|Bitmap Index Scan on calls_friendship_id/);
    expect(plan).toMatch(/^Limit .* rows=50 loops=1\)/);
  }
}, 120_000);
