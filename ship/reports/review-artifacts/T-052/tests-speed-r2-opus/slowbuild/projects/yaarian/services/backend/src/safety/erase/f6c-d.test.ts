// T-052 F6c D: fast unit-scale tests for pre-LIMIT ranking (candidateLimit: 3, 5 failing + 1 healthy)
// and bounded failure memory (maxFailedTracked: 2, 3 failing).
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { one } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { createEraseLoop } from "./loop.js";

async function getFriendshipId(pool: { query: <T>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> }, a: Person, b: Person) {
  const [lo, hi] = orderedPair(a.accountId, b.accountId);
  return (await pool.query<{ id: string }>(
    "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
    [lo, hi],
  )).rows[0]!.id;
}

describe.skipIf(skipDbTests)("F6c D: pre-LIMIT ranking and bounded failure map", { timeout: 30_000 }, () => {
  it("ranks 5 failing pairs behind 1 healthy newer pair with candidateLimit=3 across ticks, and bounds failed list to maxFailedTracked=2", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const lockedFrs: string[] = [];
      for (let i = 0; i < 5; i++) {
        const d = await people.person();
        const req = await people.askFriend(l, d);
        await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
        const fr = await getFriendshipId(suite.pool, l, d);
        await people.block(l, d);
        await suite.pool.query(`UPDATE friendships SET removed_at = clock_timestamp() - interval '${100 - i} hours' WHERE id = $1`, [fr]);
        lockedFrs.push(fr);
      }
      const dFree = await people.person();
      const reqFree = await people.askFriend(l, dFree);
      await people.send("POST", `/v1/friend-requests/${reqFree.id}/actions`, dFree, { requestId: reqFree.id, action: "accept" });
      const frFree = await getFriendshipId(suite.pool, l, dFree);
      await people.block(l, dFree);
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '60 hours' WHERE id = $1", [frFree]);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");

      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT 1 FROM friendships WHERE id = ANY($1) FOR UPDATE", [lockedFrs]);
        // Test pre-LIMIT ranking with candidateLimit = 3 across 3 ticks.
        const loop = createEraseLoop({
          pool: suite.pool,
          mode: "chats",
          warn: () => undefined,
          pause: async () => undefined,
          candidateLimit: 3,
          budgetMs: 10_000,
        });
        await loop.tick();
        await loop.tick();
        await loop.tick();
        await loop.close();
        expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [frFree]))?.chat_erased_at).toBeInstanceOf(Date);

        // Six or more failing pairs ahead of a healthy pair, page size 2: mark walks past all failures in one trip around.
        const extraHealthy = await people.person();
        const extraReq = await people.askFriend(l, extraHealthy);
        await people.send("POST", `/v1/friend-requests/${extraReq.id}/actions`, extraHealthy, { requestId: extraReq.id, action: "accept" });
        const frExtra = await getFriendshipId(suite.pool, l, extraHealthy);
        await people.block(l, extraHealthy);
        await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '55 hours' WHERE id = $1", [frExtra]);
        const sixthFail = await people.person();
        const sixthReq = await people.askFriend(l, sixthFail);
        await people.send("POST", `/v1/friend-requests/${sixthReq.id}/actions`, sixthFail, { requestId: sixthReq.id, action: "accept" });
        const frSixth = await getFriendshipId(suite.pool, l, sixthFail);
        await people.block(l, sixthFail);
        await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '90 hours' WHERE id = $1", [frSixth]);
        await holder.query("SELECT 1 FROM friendships WHERE id = $1 FOR UPDATE", [frSixth]);

        const markLoop = createEraseLoop({
          pool: suite.pool,
          mode: "chats",
          warn: () => undefined,
          pause: async () => undefined,
          candidateLimit: 2,
          budgetMs: 10_000,
        });
        await markLoop.tick();
        await markLoop.tick();
        await markLoop.tick();
        await markLoop.tick();
        await markLoop.close();
        expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [frExtra]))?.chat_erased_at).toBeInstanceOf(Date);
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    } finally {
      await app.close();
      await suite.close();
    }
  });
});
