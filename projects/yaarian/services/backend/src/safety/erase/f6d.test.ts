// T-052 F6d: red tests for 602/590 (mark replaces bounded memory), 578 (SET LOCAL before COMMIT),
// 750 (check and dry-run use dueForChatEraseSql), and 751 (CLI rejects missing ERASING in staging/prod).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { transact } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { createEraseLoop } from "./loop.js";
import { runEraseCommand } from "./main.js";

const CLI_PATH = fileURLToPath(new URL("../../../dist/safety/erase/main.js", import.meta.url));

async function getFriendshipId(pool: { query: <T>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> }, a: Person, b: Person) {
  const [lo, hi] = orderedPair(a.accountId, b.accountId);
  return (await pool.query<{ id: string }>(
    "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
    [lo, hi],
  )).rows[0]!.id;
}

describe.skipIf(skipDbTests)("F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting", { timeout: 30_000 }, () => {
  it("602: visits all due pairs with same ended and only id differing across ticks, with no memory bound", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const frs: string[] = [];
      const sameEnded = "2026-01-01T00:00:00.123456Z";
      for (let i = 0; i < 6; i++) {
        const d = await people.person();
        const req = await people.askFriend(l, d);
        await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
        const fr = await getFriendshipId(suite.pool, l, d);
        await people.block(l, d);
        await suite.pool.query("UPDATE friendships SET removed_at = $1::timestamptz WHERE id = $2", [sameEnded, fr]);
        frs.push(fr);
      }
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");

      // Hold locks on all 6 so every pair fails and the loop must walk all 6 in one trip around.
      const holder = await suite.pool.connect();
      const origQuery = suite.pool.query.bind(suite.pool);
      const attemptedIds: string[] = [];
      const wrappedPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "query") {
            return (...args: Parameters<typeof origQuery>) => {
              const sql = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string })?.text ?? "";
              if (sql.includes("UNNEST($1::text[])")) {
                throw new Error("UNNEST must not be used after F6d");
              }
              return origQuery(...args);
            };
          }
          if (prop === "connect") {
            return async () => {
              const client = await target.connect();
              const cQuery = client.query.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (req: unknown, vals?: unknown[]) => {
                      const sql = typeof req === "string" ? req : (req as { text?: string })?.text ?? "";
                      const params = vals ?? (typeof req === "object" && req !== null ? (req as { values?: unknown[] }).values : undefined);
                      if (sql.includes("DELETE FROM messages") && typeof params?.[0] === "string") {
                        attemptedIds.push(params[0]);
                      }
                      return vals !== undefined ? cQuery(req as string, vals) : cQuery(req as string);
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
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT 1 FROM friendships WHERE id = ANY($1) FOR UPDATE", [frs]);
        const loop = createEraseLoop({
          pool: wrappedPool,
          mode: "chats",
          warn: () => undefined,
          pause: async () => undefined,
          candidateLimit: 2,
          budgetMs: 10_000,
        });
        // Three ticks with candidateLimit=2 must visit all 6 pairs exactly once (no skip, no duplicate).
        await loop.tick();
        await loop.tick();
        await loop.tick();
        await loop.close();
        expect(attemptedIds).toHaveLength(6);
        expect(new Set(attemptedIds).size).toBe(6);
        expect(attemptedIds.sort()).toEqual([...frs].sort());
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("602: moves the mark when a step throws after budget expires, and does NOT move it when budget expires mid-pair", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const d1 = await people.person();
      const req1 = await people.askFriend(l, d1);
      await people.send("POST", `/v1/friend-requests/${req1.id}/actions`, d1, { requestId: req1.id, action: "accept" });
      const fr1 = await getFriendshipId(suite.pool, l, d1);
      await people.block(l, d1);
      const d2 = await people.person();
      const req2 = await people.askFriend(l, d2);
      await people.send("POST", `/v1/friend-requests/${req2.id}/actions`, d2, { requestId: req2.id, action: "accept" });
      const fr2 = await getFriendshipId(suite.pool, l, d2);
      await people.block(l, d2);

      // Same date, fr1 older by 1 microsecond so fr1 is first without a mark.
      await suite.pool.query("UPDATE friendships SET removed_at = '2026-01-01T00:00:00.100001Z'::timestamptz WHERE id = $1", [fr1]);
      await suite.pool.query("UPDATE friendships SET removed_at = '2026-01-01T00:00:00.100002Z'::timestamptz WHERE id = $1", [fr2]);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");

      let mono = 1_000;
      const attempted: string[] = [];
      const origConnect = suite.pool.connect.bind(suite.pool);
      const wrappedPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const cQuery = client.query.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (req: unknown, vals?: unknown[]) => {
                      const sql = typeof req === "string" ? req : (req as { text?: string })?.text ?? "";
                      const params = vals ?? (typeof req === "object" && req !== null ? (req as { values?: unknown[] }).values : undefined);
                      if (sql.includes("DELETE FROM messages") && typeof params?.[0] === "string") {
                        attempted.push(params[0]);
                        if (params[0] === fr1) {
                          // Slow failure: blows past the budget AND throws.
                          mono += 15_000;
                          throw new Error("simulated slow failure");
                        }
                      }
                      return vals !== undefined ? cQuery(req as string, vals) : cQuery(req as string);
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

      const loop = createEraseLoop({
        pool: wrappedPool,
        mode: "chats",
        warn: () => undefined,
        now: () => mono,
        pause: async () => undefined,
        candidateLimit: 1,
        budgetMs: 10_000,
      });
      await loop.tick();
      expect(attempted).toEqual([fr1]);
      // Next tick: mark MUST have moved past fr1 (by microsecond comparison), so fr2 is tried next.
      await loop.tick();
      await loop.close();
      expect(attempted).toEqual([fr1, fr2]);

      // Second half: budget expires in the middle of a pair (deleted_batch, nothing thrown) -> mark MUST NOT move.
      await suite.pool.query("UPDATE friendships SET chat_erased_at = NULL WHERE id = $1", [fr2]);
      await suite.pool.query(
        `INSERT INTO messages (id, friendship_id, sender, text, sent_at)
         SELECT 'msg_mid_' || g, $1, $2, 'm' || g, clock_timestamp() - interval '50 hours'
         FROM generate_series(1, 501) AS g`,
        [fr1, l.accountId],
      );
      let midMono = 1_000;
      const midAttempted: string[] = [];
      const midPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const cQuery = client.query.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (req: unknown, vals?: unknown[]) => {
                      const sql = typeof req === "string" ? req : (req as { text?: string })?.text ?? "";
                      const params = vals ?? (typeof req === "object" && req !== null ? (req as { values?: unknown[] }).values : undefined);
                      if (sql.includes("DELETE FROM messages") && typeof params?.[0] === "string") {
                        midAttempted.push(params[0]);
                        // First batch finishes cleanly, then round budget is exhausted.
                        if (midAttempted.length === 1) midMono += 15_000;
                      }
                      return vals !== undefined ? cQuery(req as string, vals) : cQuery(req as string);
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
      const midLoop = createEraseLoop({
        pool: midPool,
        mode: "chats",
        warn: () => undefined,
        now: () => midMono,
        pause: async () => undefined,
        candidateLimit: 1,
        budgetMs: 10_000,
      });
      await midLoop.tick();
      expect(midAttempted).toEqual([fr1]);
      // Reset budget for next tick: mark MUST still be before fr1, so fr1 continues before fr2.
      midMono = 1_000;
      await midLoop.tick();
      await midLoop.close();
      expect(midAttempted[0]).toBe(fr1);
      expect(midAttempted[1]).toBe(fr1);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("578: sends SET LOCAL statement_timeout before COMMIT and bounds work inside COMMIT; sends nothing extra without option", async () => {
    const suite = await isolatedDatabase();
    try {
      await suite.pool.query(`
        CREATE TABLE f6d_defer_tbl (id int PRIMARY KEY);
        CREATE FUNCTION f6d_defer_sleep() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN PERFORM pg_sleep(1.5); RETURN NEW; END $$;
        CREATE CONSTRAINT TRIGGER f6d_defer_trig AFTER INSERT ON f6d_defer_tbl
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION f6d_defer_sleep();
      `);

      const seenTimeoutBeforeCommit: number[] = [];
      const origConnectCommit = suite.pool.connect.bind(suite.pool);
      const commitPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnectCommit();
              const cQuery = client.query.bind(client);
              let lastSetTimeout: number | undefined;
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (req: unknown, vals?: unknown[]) => {
                      const sql = typeof req === "string" ? req : (req as { text?: string })?.text ?? "";
                      const m = sql.match(/^SET LOCAL statement_timeout = (\d+)$/);
                      if (m) lastSetTimeout = Number(m[1]);
                      if (sql === "COMMIT" && lastSetTimeout !== undefined) {
                        seenTimeoutBeforeCommit.push(lastSetTimeout);
                      }
                      return vals !== undefined ? cQuery(req as string, vals) : cQuery(req as string);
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
      const start = performance.now();
      await expect(
        transact(commitPool, async (db) => {
          await db.query("INSERT INTO f6d_defer_tbl VALUES (1)");
          await db.query("SELECT pg_sleep(0.35)");
        }, { statementTimeoutMs: 1_000, transactionTimeoutMs: 1_000 }),
      ).rejects.toThrow(/statement timeout|Query read timeout/i);
      const elapsed = performance.now() - start;
      expect(elapsed).toBeLessThan(1_350);
      expect(seenTimeoutBeforeCommit).toHaveLength(1);
      expect(seenTimeoutBeforeCommit[0]).toBeLessThanOrEqual(700);
      // Confirm on a second connection that the server cancelled COMMIT and freed the lock before 1.5s.
      const checker = await suite.pool.connect();
      try {
        await checker.query("BEGIN");
        await checker.query("SET LOCAL lock_timeout = 500");
        await checker.query("SELECT id FROM f6d_defer_tbl WHERE id = 1 FOR UPDATE");
        await checker.query("ROLLBACK");
      } finally {
        checker.release();
      }
      expect(performance.now() - start).toBeLessThan(1_350);

      // Without transactionTimeoutMs: zero SET LOCAL before COMMIT.
      const seenSql: string[] = [];
      const origConnect = suite.pool.connect.bind(suite.pool);
      const wrappedPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const cQuery = client.query.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (req: unknown, vals?: unknown[]) => {
                      const sql = typeof req === "string" ? req : (req as { text?: string })?.text ?? "";
                      seenSql.push(sql);
                      return vals !== undefined ? cQuery(req as string, vals) : cQuery(req as string);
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
      await transact(wrappedPool, async (db) => {
        await db.query("SELECT 1");
      });
      expect(seenSql.some((s) => s.includes("statement_timeout"))).toBe(false);
    } finally {
      await suite.close();
    }
  });

  it("578: releases client exactly once and returns original error when SET LOCAL before COMMIT fails or arrives late", async () => {
    const suite = await isolatedDatabase();
    try {
      // Case 1: SET LOCAL before COMMIT throws a DB error.
      let mono = 1_000;
      const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => mono);
      const released1: unknown[] = [];
      const sentSql1: string[] = [];
      const origConnect = suite.pool.connect.bind(suite.pool);
      const pool1 = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const cQuery = client.query.bind(client);
              const cRelease = client.release.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (req: unknown, vals?: unknown[]) => {
                      const sql = typeof req === "string" ? req : (req as { text?: string })?.text ?? "";
                      sentSql1.push(sql);
                      if (sql.includes("SELECT 1")) mono += 400;
                      if (sql.startsWith("SET LOCAL statement_timeout = 600")) {
                        return Promise.reject(new Error("boom before commit"));
                      }
                      return vals !== undefined ? cQuery(req as string, vals) : cQuery(req as string);
                    };
                  }
                  if (cp === "release") {
                    return (err?: Error | boolean) => {
                      released1.push(err);
                      return cRelease(err);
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
        transact(pool1, async (db) => { await db.query("SELECT 1"); }, { statementTimeoutMs: 1_000, transactionTimeoutMs: 1_000 }),
      ).rejects.toThrow("boom before commit");
      expect(released1).toHaveLength(1);
      expect(sentSql1).toContain("ROLLBACK");
      expect(sentSql1).not.toContain("COMMIT");

      // Case 2: answer to SET LOCAL before COMMIT arrives after deadline.
      mono = 1_000;
      const released2: unknown[] = [];
      const pool2 = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const cQuery = client.query.bind(client);
              const cRelease = client.release.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (req: unknown, vals?: unknown[]) => {
                      const sql = typeof req === "string" ? req : (req as { text?: string })?.text ?? "";
                      if (sql.includes("SELECT 1")) mono += 400;
                      if (sql.startsWith("SET LOCAL statement_timeout = 600")) {
                        mono += 700;
                      }
                      return vals !== undefined ? cQuery(req as string, vals) : cQuery(req as string);
                    };
                  }
                  if (cp === "release") {
                    return (err?: Error | boolean) => {
                      released2.push(err);
                      return cRelease(err);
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
        transact(pool2, async (db) => { await db.query("SELECT 1"); }, { statementTimeoutMs: 1_000, transactionTimeoutMs: 1_000 }),
      ).rejects.toThrow("Query read timeout");
      expect(released2).toHaveLength(1);
      expect(released2[0]).toBeInstanceOf(Error);

      // Case 3: SET LOCAL before COMMIT fails AND the ROLLBACK after it also fails -> released once with an Error.
      mono = 1_000;
      const released3: unknown[] = [];
      const pool3 = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const cQuery = client.query.bind(client);
              const cRelease = client.release.bind(client);
              let setFailed = false;
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (req: unknown, vals?: unknown[]) => {
                      const sql = typeof req === "string" ? req : (req as { text?: string })?.text ?? "";
                      if (sql.includes("SELECT 1")) mono += 400;
                      if (sql.startsWith("SET LOCAL statement_timeout = 600")) {
                        setFailed = true;
                        return Promise.reject(new Error("set failed before commit"));
                      }
                      if (setFailed && sql === "ROLLBACK") {
                        return Promise.reject(new Error("rollback failed too"));
                      }
                      return vals !== undefined ? cQuery(req as string, vals) : cQuery(req as string);
                    };
                  }
                  if (cp === "release") {
                    return (err?: Error | boolean) => {
                      released3.push(err);
                      // Always destroy this real client since our fake rollback threw before sending ROLLBACK.
                      return cRelease(err ?? true);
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
        transact(pool3, async (db) => { await db.query("SELECT 1"); }, { statementTimeoutMs: 1_000, transactionTimeoutMs: 1_000 }),
      ).rejects.toThrow("set failed before commit");
      expect(released3).toHaveLength(1);
      expect(released3[0]).toBeInstanceOf(Error);
      perfSpy.mockRestore();
    } finally {
      await suite.close();
    }
  });

  it("750: check and dry-run count due chats with dueForChatEraseSql (excludes too-young pair even when line is ahead)", async () => {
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
      await suite.pool.query(
        "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ('msg_f6d_750', $1, $2, 'hello', clock_timestamp() - interval '10 hours')",
        [fr, l.accountId],
      );
      await people.block(l, d);
      // Pair ended only 10 hours ago, but line is pushed ahead to now.
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '10 hours' WHERE id = $1", [fr]);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() WHERE id = 1");

      const checkOut: string[] = [];
      expect(await runEraseCommand(suite.pool, ["check"], (s) => checkOut.push(s))).toBe(0);
      expect(checkOut.join("\n")).toMatch(/due=0/);
      expect(checkOut.join("\n")).toMatch(/oldest_hours=none/);

      const dryOut: string[] = [];
      expect(await runEraseCommand(suite.pool, ["dry-run"], (s) => dryOut.push(s))).toBe(0);
      expect(dryOut.join("\n")).toBe("due_chats=0 due_messages=0");
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("751: CLI exits 1 with erasing_setting_required in staging when ERASING is missing", () => {
    const res = spawnSync(process.execPath, [CLI_PATH, "check"], {
      env: {
        PATH: process.env.PATH,
        DEPLOY_ENV: "staging",
        DATABASE_URL: "postgres://invalid:invalid@127.0.0.1:1/nope", // pragma: allowlist secret
        REDIS_URL: "redis://127.0.0.1:1",
        LIVEKIT_URL: "wss://livekit.example.com",
        LIVEKIT_API_KEY: "k",
        LIVEKIT_API_SECRET: "x".repeat(32),
        LIVEKIT_WEBHOOK_ENABLED: "true",
        LIVEKIT_WEBHOOK_PORT: "7881",
        LIVEKIT_ROOM_SCOPE: "exclusive",
        DISCOVERY_CURSOR_SECRET: "y".repeat(32),
        CONSENT_ERA: "1",
        INVITATION_REQUIRED: "true",
        FRIEND_CALLS_ENABLED: "false",
      },
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(res.status).toBe(1);
    expect(res.stderr.trim()).toBe("erasing_setting_required");
  });
});
