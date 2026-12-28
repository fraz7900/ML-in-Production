// T-052 F6c: red tests for F-T-052-598 (clock rollback mid-tick), 546 (microsecond-exact line in SQL),
// 578 (shared monotonic 1 s transaction deadline incl. COMMIT & uncertain COMMIT),
// and 602/590/591/608 (one list per minute, ranked before LIMIT, bounded failure map, stale not_due skipped).
import { newOpaqueId } from "@yaarian/shared";
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { one, transact } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { eraseChatStep } from "./chat-step.js";
import { advanceLine } from "./line.js";
import { createEraseLoop } from "./loop.js";

async function getFriendshipId(pool: { query: <T>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> }, a: Person, b: Person) {
  const [lo, hi] = orderedPair(a.accountId, b.accountId);
  return (await pool.query<{ id: string }>(
    "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
    [lo, hi],
  )).rows[0]!.id;
}

describe.skipIf(skipDbTests)("F6c: line, step, deadline, queue (598, 546, 578, 602)", { timeout: 60_000 }, () => {
  it("598: never erases a chat ended less than 48 h before the DB clock even when erase_line is ahead", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const d = await people.person();
      const req = await people.askFriend(l, d);
      await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, l, d);
      await suite.pool.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1,$2,$3,'fresh block',now())", [newOpaqueId("msg"), fr, d.accountId]);
      await people.block(l, d);
      // Simulate clock rollback: line is 1 hour ahead of the new block, so ended < line,
      // BUT ended is only moments ago (< 48 h before DB clock)!
      await suite.pool.query(
        "UPDATE erase_line SET line = (SELECT removed_at FROM friendships WHERE id = $1) + interval '1 hour' WHERE id = 1",
        [fr],
      );

      // Step MUST refuse to erase (both delete and final update).
      const stepRes = await eraseChatStep(suite.pool, fr);
      expect(stepRes.status).toBe("not_due");
      expect((await one<{ c: number }>(suite.pool, "SELECT count(*)::int AS c FROM messages WHERE friendship_id = $1", [fr]))!.c).toBe(1);
      expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [fr]))?.chat_erased_at).toBeNull();

      // Fresh pair with opener_* and NO message, line ahead -> final UPDATE must stay not_due with opener_* untouched.
      const dNoMsg = await people.person();
      const reqNoMsg = await people.askFriend(l, dNoMsg);
      await people.send("POST", `/v1/friend-requests/${reqNoMsg.id}/actions`, dNoMsg, { requestId: reqNoMsg.id, action: "accept" });
      const frNoMsg = await getFriendshipId(suite.pool, l, dNoMsg);
      await suite.pool.query(
        "UPDATE friendships SET opener_asked_by = $2, opener_prompt_id = 'learn_together', opener_language = 'es', opener_interest = 'music' WHERE id = $1",
        [frNoMsg, dNoMsg.accountId],
      );
      await people.block(l, dNoMsg);
      await suite.pool.query("UPDATE erase_line SET line = (SELECT removed_at FROM friendships WHERE id = $1) + interval '1 hour' WHERE id = 1", [frNoMsg]);
      expect((await eraseChatStep(suite.pool, frNoMsg)).status).toBe("not_due");
      const openerRow = await one<{ opener_prompt_id: string | null; chat_erased_at: Date | null }>(
        suite.pool,
        "SELECT opener_prompt_id, chat_erased_at FROM friendships WHERE id = $1",
        [frNoMsg],
      );
      expect(openerRow).toEqual({ opener_prompt_id: "learn_together", chat_erased_at: null });
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("546: preserves exact microseconds across two consecutive 24-hour advances", async () => {
    const suite = await isolatedDatabase();
    try {
      const t0 = "2026-06-01T12:00:00.123987Z";
      const t1 = "2026-06-02T12:00:00.123987Z";
      const t2 = "2026-06-03T12:00:00.123987Z";
      // Line starts at t0 - 48h (exact microseconds).
      await suite.pool.query("UPDATE erase_line SET line = $1::timestamptz - interval '48 hours' WHERE id = 1", [t0]);

      const r1 = await advanceLine(suite.pool, { now: t1 });
      expect(r1.status).toBe("ok");
      const line1 = (await one<{ line: string }>(suite.pool, "SELECT line::text FROM erase_line WHERE id = 1"))!.line;
      expect(line1).toContain("12:00:00.123987");

      // Second consecutive exact 24 h advance MUST succeed (losing even 1 us causes clock_ahead!).
      const r2 = await advanceLine(suite.pool, { now: t2 });
      expect(r2.status).toBe("ok");
      const line2 = (await one<{ line: string }>(suite.pool, "SELECT line::text FROM erase_line WHERE id = 1"))!.line;
      expect(line2).toContain("12:00:00.123987");
    } finally {
      await suite.close();
    }
  });

  it("578: bounds the whole transaction (including COMMIT) with a shared monotonic deadline and discards client on uncertain COMMIT", async () => {
    const suite = await isolatedDatabase();
    let mono = 1000;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => mono);
    try {
      // With 1000 ms budget, first statement consumes 620 ms, COMMIT consumes 620 ms -> MUST fail & discard client!
      const origConnect = suite.pool.connect.bind(suite.pool);
      const releasedWith: unknown[] = [];
      const wrappedPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const origQuery = client.query.bind(client);
              const origRelease = client.release.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (request: unknown, values?: unknown) => {
                      const text = typeof request === "string" ? request : (request as { text?: string })?.text ?? "";
                      if (text === "DELETE" || text.includes("SELECT 1")) {
                        mono += 620;
                      } else if (text === "COMMIT") {
                        mono += 620;
                      }
                      return values !== undefined
                        ? origQuery(request as string, values as unknown[])
                        : origQuery(request as string);
                    };
                  }
                  if (cp === "release") {
                    return (err?: Error | boolean) => {
                      releasedWith.push(err);
                      return origRelease(err);
                    };
                  }
                  const v = Reflect.get(c, cp, c);
                  return typeof v === "function" ? v.bind(c) : v;
                },
              });
            };
          }
          const v = Reflect.get(target, prop, target);
          return typeof v === "function" ? v.bind(target) : v;
        },
      });

      await expect(
        transact(wrappedPool, async (db) => {
          await db.query("SELECT 1");
        }, { transactionTimeoutMs: 1_000 }),
      ).rejects.toThrow();

      // Now simulate lost COMMIT answer: connection MUST be discarded (released with error), not returned clean.
      mono = 1000;
      const lostReleased: unknown[] = [];
      const lostPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const origQuery = client.query.bind(client);
              const origRelease = client.release.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (request: unknown, values?: unknown) => {
                      const text = typeof request === "string" ? request : (request as { text?: string })?.text ?? "";
                      if (text === "COMMIT") {
                        return Promise.reject(Object.assign(new Error("connection lost"), { code: "08006" }));
                      }
                      return values !== undefined
                        ? origQuery(request as string, values as unknown[])
                        : origQuery(request as string);
                    };
                  }
                  if (cp === "release") {
                    return (err?: Error | boolean) => {
                      lostReleased.push(err);
                      return origRelease(err);
                    };
                  }
                  const v = Reflect.get(c, cp, c);
                  return typeof v === "function" ? v.bind(c) : v;
                },
              });
            };
          }
          const v = Reflect.get(target, prop, target);
          return typeof v === "function" ? v.bind(target) : v;
        },
      });
      await expect(
        transact(lostPool, async (db) => { await db.query("SELECT 1"); }, { transactionTimeoutMs: 1_000 }),
      ).rejects.toThrow(/connection lost/);
      expect(lostReleased.length).toBe(1);
      expect(lostReleased[0]).toBeTruthy();
    } finally {
      perfSpy.mockRestore();
      await suite.close();
    }
  });

  it("602/590/591/608: ranks failed pairs behind ALL others before LIMIT (even with >50 failing) and queries the candidate list once per tick", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      // Create 55 older pairs that will be locked (fail) + 1 newer free pair.
      const lockedFrs: string[] = [];
      for (let i = 0; i < 55; i++) {
        const d = await people.person();
        const req = await people.askFriend(l, d);
        await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
        const fr = await getFriendshipId(suite.pool, l, d);
        await people.block(l, d);
        await suite.pool.query(`UPDATE friendships SET removed_at = clock_timestamp() - interval '${120 - i * 0.5} hours' WHERE id = $1`, [fr]);
        lockedFrs.push(fr);
      }
      const dFree = await people.person();
      const reqFree = await people.askFriend(l, dFree);
      await people.send("POST", `/v1/friend-requests/${reqFree.id}/actions`, dFree, { requestId: reqFree.id, action: "accept" });
      const frFree = await getFriendshipId(suite.pool, l, dFree);
      await people.block(l, dFree);
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '60 hours' WHERE id = $1", [frFree]);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");

      // Count how many times the candidate list SQL runs in a single tick.
      let listQueries = 0;
      const origQuery = suite.pool.query.bind(suite.pool);
      const wrappedPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "query") {
            return (...args: Parameters<typeof origQuery>) => {
              const sql = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string })?.text ?? "";
              if (sql.includes("SELECT f.id") && sql.includes("FROM friendships f")) listQueries++;
              return origQuery(...args);
            };
          }
          const v = Reflect.get(target, prop, target);
          return typeof v === "function" ? v.bind(target) : v;
        },
      });

      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT 1 FROM friendships WHERE id = ANY($1) FOR UPDATE", [lockedFrs]);
        const loop = createEraseLoop({
          pool: wrappedPool,
          mode: "chats",
          warn: () => undefined,
          pause: async () => undefined,
          budgetMs: 60_000,
        });
        await loop.tick();
        await loop.close();
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }

      // Free pair MUST have been reached and erased despite 55 older failing pairs (>50 LIMIT)!
      expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [frFree]))?.chat_erased_at).toBeInstanceOf(Date);
      // Candidate list MUST have been queried ONCE for the whole tick!
      expect(listQueries).toBe(1);
    } finally {
      await app.close();
      await suite.close();
    }
  });
});
