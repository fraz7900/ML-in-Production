// T-052 F6e: red tests for 578 (SET CONSTRAINTS ALL IMMEDIATE before COMMIT, real waiter proven via pg_blocking_pids),
// 780 (DateStyle/TimeZone-independent UTC mark with microseconds), 782 (ROLLBACK on late answer before COMMIT),
// 753 (fresh unmarked list excludes young-only pair), and 570 (empty chat at exact line returns not_due).
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { one, transact } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { eraseChatStep } from "./chat-step.js";
import { createEraseLoop } from "./loop.js";

async function getFriendshipId(pool: { query: <T>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> }, a: Person, b: Person) {
  const [lo, hi] = orderedPair(a.accountId, b.accountId);
  return (await pool.query<{ id: string }>(
    "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
    [lo, hi],
  )).rows[0]!.id;
}

describe.skipIf(skipDbTests)("F6e: deferred constraints before COMMIT, UTC mark, and guards", { timeout: 30_000 }, () => {
  it("578: frees an existing row lock before 1350 ms with old value preserved, after proving waiter blocked via pg_blocking_pids", async () => {
    const suite = await isolatedDatabase();
    try {
      await suite.pool.query(`
        CREATE TABLE f6e_lock_tbl (id int PRIMARY KEY, val text NOT NULL);
        INSERT INTO f6e_lock_tbl VALUES (1, 'old');
        CREATE FUNCTION f6e_defer_sleep() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN PERFORM pg_sleep(1.5); RETURN NEW; END $$;
        CREATE CONSTRAINT TRIGGER f6e_defer_trig AFTER UPDATE ON f6e_lock_tbl
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION f6e_defer_sleep();
      `);

      const waiter = await suite.pool.connect();
      const observer = await suite.pool.connect();
      const waiterPid = (await waiter.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      let txPid = 0;
      let sawBlocker = false;
      let waiterStart = 0;
      let waiterElapsed = 0;
      let waiterPromise: Promise<unknown> | undefined;
      let stopPoll = false;
      const pollPromise = (async () => {
        while (!stopPoll && !sawBlocker) {
          if (txPid > 0 && waiterStart > 0) {
            const res = await observer.query<{ pids: number[] }>(
              "SELECT pg_blocking_pids($1) AS pids",
              [waiterPid],
            );
            if (res.rows[0]?.pids.includes(txPid)) sawBlocker = true;
          }
          if (!sawBlocker) await new Promise((r) => setTimeout(r, 10));
        }
      })();

      const start = performance.now();
      const txError = await transact(suite.pool, async (db) => {
        txPid = (await db.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
        await db.query("UPDATE f6e_lock_tbl SET val = 'new' WHERE id = 1");
        waiterStart = performance.now();
        waiterPromise = waiter.query("SELECT val FROM f6e_lock_tbl WHERE id = 1 FOR UPDATE").then((r) => {
          waiterElapsed = performance.now() - start;
          return r.rows[0]?.val;
        });
        await db.query("SELECT pg_sleep(0.35)");
      }, { statementTimeoutMs: 1_000, transactionTimeoutMs: 1_000 }).then(() => null, (e: Error) => e);

      const waiterVal = await waiterPromise;
      stopPoll = true;
      await pollPromise;
      waiter.release();
      observer.release();

      expect(txError).toBeInstanceOf(Error);
      expect(txError!.message).toMatch(/statement timeout|Query read timeout/i);
      expect(sawBlocker).toBe(true);
      expect(waiterElapsed).toBeLessThan(1_350);
      expect(waiterVal).toBe("old");
      const finalRow = await one<{ val: string }>(suite.pool, "SELECT val FROM f6e_lock_tbl WHERE id = 1");
      expect(finalRow?.val).toBe("old");
    } finally {
      await suite.close();
    }
  });

  it("780: visits a healthy 6th pair behind 5 failing pairs with equal ended under SQL, MDY / Asia/Shanghai and Postgres, DMY / Asia/Kolkata", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const cases: Array<{ dateStyle: string; tz: string }> = [
      { dateStyle: "SQL, MDY", tz: "Asia/Shanghai" },
      { dateStyle: "Postgres, DMY", tz: "Asia/Kolkata" },
    ];
    for (const { dateStyle, tz } of cases) {
      const suite = await isolatedDatabase();
      const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
      const people = callPeople(app, suite.pool);
      const origConnect = suite.pool.connect.bind(suite.pool);
      const stylePool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "query") {
            return async (sql: unknown, vals?: unknown[]) => {
              const client = await origConnect();
              try {
                await client.query(`SET DateStyle = '${dateStyle}'`);
                await client.query(`SET TimeZone = '${tz}'`);
                return await (vals !== undefined ? client.query(sql as string, vals) : client.query(sql as string));
              } finally {
                await client.query("RESET DateStyle; RESET TimeZone");
                client.release();
              }
            };
          }
          const v = Reflect.get(target, prop, target);
          return typeof v === "function" ? v.bind(target) : v;
        },
      });
      const holder = await suite.pool.connect();
      try {
        const l = await people.person();
        const sameEnded = "2026-01-01T00:00:00.123456Z";
        const frs: string[] = [];
        for (let i = 0; i < 6; i++) {
          const d = await people.person();
          const req = await people.askFriend(l, d);
          await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
          const fr = await getFriendshipId(suite.pool, l, d);
          await people.block(l, d);
          await suite.pool.query("UPDATE friendships SET removed_at = $1::timestamptz WHERE id = $2", [sameEnded, fr]);
          frs.push(fr);
        }
        const pgOrdered = (await suite.pool.query<{ id: string }>(
          "SELECT id FROM friendships WHERE id = ANY($1) ORDER BY id ASC",
          [frs],
        )).rows.map((r) => r.id);
        const failing = pgOrdered.slice(0, 5);
        const healthy = pgOrdered[5]!;
        await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");

        await holder.query("BEGIN");
        await holder.query("SELECT 1 FROM friendships WHERE id = ANY($1) FOR UPDATE", [failing]);

        const seenMarks: string[] = [];
        const trackedPool = new Proxy(stylePool, {
          get(target, prop) {
            if (prop === "query") {
              return async (sql: unknown, vals?: unknown[]) => {
                if (typeof sql === "string" && sql.includes("CASE WHEN") && typeof vals?.[0] === "string") {
                  seenMarks.push(vals[0]);
                }
                return Reflect.apply(target.query, target, vals !== undefined ? [sql, vals] : [sql]);
              };
            }
            const v = Reflect.get(target, prop, target);
            return typeof v === "function" ? v.bind(target) : v;
          },
        });

        const loop = createEraseLoop({
          pool: trackedPool,
          mode: "chats",
          warn: () => undefined,
          pause: async () => undefined,
          candidateLimit: 2,
          budgetMs: 10_000,
        });
        await loop.tick();
        await loop.tick();
        await loop.tick();
        await loop.close();

        expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [healthy]))?.chat_erased_at).toBeInstanceOf(Date);
        expect(seenMarks.length).toBeGreaterThanOrEqual(2);
        for (const m of seenMarks) {
          expect(m).toBe("2026-01-01T00:00:00.123456Z");
        }
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
        await app.close();
        await suite.close();
      }
    }
  });

  it("782: late answer to SET LOCAL before COMMIT sends ROLLBACK and never sends COMMIT", async () => {
    const suite = await isolatedDatabase();
    let mono = 1_000;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => mono);
    const sentSql: string[] = [];
    const released: unknown[] = [];
    try {
      const origConnect = suite.pool.connect.bind(suite.pool);
      const wrappedPool = new Proxy(suite.pool, {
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
                      sentSql.push(sql);
                      if (sql.includes("SELECT 1")) mono += 400;
                      if (sql.startsWith("SET LOCAL statement_timeout = 600")) mono += 700;
                      return vals !== undefined ? cQuery(req as string, vals) : cQuery(req as string);
                    };
                  }
                  if (cp === "release") {
                    return (err?: Error | boolean) => {
                      released.push(err);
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
        transact(wrappedPool, async (db) => { await db.query("SELECT 1"); }, { statementTimeoutMs: 1_000, transactionTimeoutMs: 1_000 }),
      ).rejects.toThrow("Query read timeout");
      expect(sentSql).toContain("ROLLBACK");
      expect(sentSql).not.toContain("COMMIT");
      expect(released).toHaveLength(1);
      expect(released[0]).toBeInstanceOf(Error);
    } finally {
      perfSpy.mockRestore();
      await suite.close();
    }
  });

  it("753: fresh unmarked list with only a too-young pair tries no step at all", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const a = await people.person();
      const b = await people.person();
      const r = await people.askFriend(a, b);
      await people.send("POST", `/v1/friend-requests/${r.id}/actions`, b, { requestId: r.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, a, b);
      await people.block(a, b);
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '47.5 hours' WHERE id = $1", [fr]);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '46 hours' WHERE id = 1");

      const stepAttempts: string[] = [];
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
                      if (sql.includes("DELETE FROM messages")) stepAttempts.push(sql);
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
      const loop = createEraseLoop({ pool: wrappedPool, mode: "chats", warn: () => undefined, pause: async () => undefined });
      await loop.tick();
      await loop.close();
      expect(stepAttempts).toHaveLength(0);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("570: empty chat ending exactly at a 55h-old line returns not_due and stays unerased", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const a = await people.person();
      const b = await people.person();
      const r = await people.askFriend(a, b);
      await people.send("POST", `/v1/friend-requests/${r.id}/actions`, b, { requestId: r.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, a, b);
      await people.block(a, b);
      const exactLine = "2026-06-01T12:00:00.123456Z";
      await suite.pool.query("UPDATE erase_line SET line = $1::timestamptz WHERE id = 1", [exactLine]);
      await suite.pool.query("UPDATE friendships SET removed_at = $1::timestamptz WHERE id = $2", [exactLine, fr]);

      const res = await eraseChatStep(suite.pool, fr);
      expect(res.status).toBe("not_due");
      expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [fr]))?.chat_erased_at).toBeNull();
    } finally {
      await app.close();
      await suite.close();
    }
  });
});
