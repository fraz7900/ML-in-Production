// T-052 F6d: guard tests for 753, 538, 564, and 570.
import { newOpaqueId } from "@yaarian/shared";
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { one } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { eraseChatStep } from "./chat-step.js";
import { dueForChatEraseSql, endedForGoodAtSql } from "./ended.js";
import { createEraseLoop } from "./loop.js";

async function getFriendshipId(pool: { query: <T>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> }, a: Person, b: Person) {
  const [lo, hi] = orderedPair(a.accountId, b.accountId);
  return (await pool.query<{ id: string }>(
    "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
    [lo, hi],
  )).rows[0]!.id;
}

describe.skipIf(skipDbTests)("F6d guards: 753, 538, 564, 570", { timeout: 30_000 }, () => {
  it("753: list skips a too-young pair standing before a due pair (limit 1); first count re-checks age after batch", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const dYoung = await people.person();
      const rY = await people.askFriend(l, dYoung);
      await people.send("POST", `/v1/friend-requests/${rY.id}/actions`, dYoung, { requestId: rY.id, action: "accept" });
      const frYoung = await getFriendshipId(suite.pool, l, dYoung);
      await people.block(l, dYoung);

      const dDue = await people.person();
      const rD = await people.askFriend(l, dDue);
      await people.send("POST", `/v1/friend-requests/${rD.id}/actions`, dDue, { requestId: rD.id, action: "accept" });
      const frDue = await getFriendshipId(suite.pool, l, dDue);
      await people.block(l, dDue);

      // Too-young pair is 47.5h old (< 48h); due pair is 50h old; line is 46h ago (ahead of both, valid clock).
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '47.5 hours' WHERE id = $1", [frYoung]);
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [frDue]);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '46 hours' WHERE id = 1");

      const stepAttempts: string[] = [];
      const origConnectList = suite.pool.connect.bind(suite.pool);
      const listPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnectList();
              const cQuery = client.query.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (req: unknown, vals?: unknown[]) => {
                      const sql = typeof req === "string" ? req : (req as { text?: string })?.text ?? "";
                      const params = vals ?? (typeof req === "object" && req !== null ? (req as { values?: unknown[] }).values : undefined);
                      if (sql.includes("DELETE FROM messages") && typeof params?.[0] === "string") {
                        stepAttempts.push(params[0]);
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
        pool: listPool,
        mode: "chats",
        warn: () => undefined,
        pause: async () => undefined,
        candidateLimit: 1,
        budgetMs: 10_000,
      });
      await loop.tick();
      expect(stepAttempts).toEqual([frDue]);
      // Second tick: only frYoung (47.5h old, < 48h, but < line=46h) remains; the list MUST NOT pick it!
      await loop.tick();
      await loop.close();
      expect(stepAttempts).toEqual([frDue]);
      expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [frDue]))?.chat_erased_at).toBeInstanceOf(Date);
      expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [frYoung]))?.chat_erased_at).toBeNull();

      // First count check: simulate clock moving behind 48h between DELETE and SELECT count(*).
      const dBatch = await people.person();
      const rB = await people.askFriend(l, dBatch);
      await people.send("POST", `/v1/friend-requests/${rB.id}/actions`, dBatch, { requestId: rB.id, action: "accept" });
      const frBatch = await getFriendshipId(suite.pool, l, dBatch);
      await suite.pool.query(
        `INSERT INTO messages (id, friendship_id, sender, text, sent_at)
         SELECT 'msg_f6d_' || g, $1, $2, 'm' || g, clock_timestamp() - interval '50 hours'
         FROM generate_series(1, 501) AS g`,
        [frBatch, l.accountId],
      );
      await people.block(l, dBatch);
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [frBatch]);

      const origConnect = suite.pool.connect.bind(suite.pool);
      let backdated = false;
      const wrappedPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const cQuery = client.query.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return async (req: unknown, vals?: unknown[]) => {
                      const sql = typeof req === "string" ? req : (req as { text?: string })?.text ?? "";
                      if (!backdated && sql.includes("SELECT count(*)::int AS c")) {
                        backdated = true;
                        await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '47 hours' WHERE id = $1", [frBatch]);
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
      // With batch deleted = 500 and 1 message left, count sees age 47h (< 48h) so remaining MUST be 0 (not due).
      const stepRes = await eraseChatStep(wrappedPool, frBatch);
      expect(stepRes.status).toBe("deleted_batch");
      expect(stepRes.deleted).toBe(500);
      expect(stepRes.remaining).toBe(0);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("538: endedForGoodAtSql covers all five permanent sources on both sides of the pair, never barred_at", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    const ended = endedForGoodAtSql("f");
    const readEnded = async (frId: string) =>
      (await one<{ e: Date | null }>(suite.pool, `SELECT ${ended} AS e FROM friendships f WHERE f.id = $1`, [frId]))?.e ?? null;
    try {
      const makePair = async () => {
        const a = await people.person();
        const b = await people.person();
        const r = await people.askFriend(a, b);
        await people.send("POST", `/v1/friend-requests/${r.id}/actions`, b, { requestId: r.id, action: "accept" });
        const fr = await getFriendshipId(suite.pool, a, b);
        const row = (await one<{ account_a: string; account_b: string }>(
          suite.pool,
          "SELECT account_a, account_b FROM friendships WHERE id = $1",
          [fr],
        ))!;
        return { a: row.account_a, b: row.account_b, fr };
      };

      // 1. friendships.removed_at
      const p1 = await makePair();
      expect(await readEnded(p1.fr)).toBeNull();
      await suite.pool.query("UPDATE friendships SET removed_at = '2026-01-01T00:00:00Z' WHERE id = $1", [p1.fr]);
      expect(await readEnded(p1.fr)).toBeInstanceOf(Date);

      // 2. account_a.closed_at
      const p2 = await makePair();
      await suite.pool.query("UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(), install_id = NULL, install_hash = NULL, closed_at = '2026-01-01T00:00:00Z' WHERE id = $1", [p2.a]);
      expect(await readEnded(p2.fr)).toBeInstanceOf(Date);

      // 3. account_b.closed_at
      const p3 = await makePair();
      await suite.pool.query("UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(), install_id = NULL, install_hash = NULL, closed_at = '2026-01-01T00:00:00Z' WHERE id = $1", [p3.b]);
      expect(await readEnded(p3.fr)).toBeInstanceOf(Date);

      // 4. account_a account_erasures.asked_at
      const p4 = await makePair();
      await suite.pool.query("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, '2026-01-01T00:00:00Z', '2026-01-08T00:00:00Z')", [p4.a]);
      expect(await readEnded(p4.fr)).toBeInstanceOf(Date);

      // 5. account_b account_erasures.asked_at
      const p5 = await makePair();
      await suite.pool.query("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, '2026-01-01T00:00:00Z', '2026-01-08T00:00:00Z')", [p5.b]);
      expect(await readEnded(p5.fr)).toBeInstanceOf(Date);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("564: a POST /v1/reports held before INSERT keeps message text and time while line moves and step deletes the message", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    let releaseInsert!: () => void;
    let insertReached!: () => void;
    const waitInsert = new Promise<void>((r) => { insertReached = r; });
    const waitRelease = new Promise<void>((r) => { releaseInsert = r; });
    let heldOnce = false;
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
                  return async (req: unknown, vals?: unknown[]) => {
                    const sql = typeof req === "string" ? req : (req as { text?: string })?.text ?? "";
                    if (!heldOnce && sql.includes("INSERT INTO reports")) {
                      heldOnce = true;
                      insertReached();
                      await waitRelease;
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
    const app = buildApp({ config: suite.config, pool: wrappedPool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const a = await people.person();
      const b = await people.person();
      const r = await people.askFriend(a, b);
      await people.send("POST", `/v1/friend-requests/${r.id}/actions`, b, { requestId: r.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, a, b);
      const msgId = newOpaqueId("msg");
      await suite.pool.query(
        "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $2, $3, 'keep-me-evidence', '2026-06-01T12:00:00.654321Z')",
        [msgId, fr, a.accountId],
      );
      const origMsg = (await one<{ sent_at: Date }>(suite.pool, "SELECT sent_at FROM messages WHERE id = $1", [msgId]))!;
      await people.block(a, b);
      // Line is behind right now (50h old chat, line at 60h ago), so report is allowed.
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [fr]);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '60 hours' WHERE id = 1");

      const reportPromise = people.send("POST", "/v1/reports", b, {
        targetAccountId: a.accountId,
        context: "chat",
        messageId: msgId,
        category: "harassment",
      });
      const first = await Promise.race([
        waitInsert.then(() => "held" as const),
        reportPromise.then((res) => ({ status: res.statusCode, body: res.body })),
      ]);
      expect(first).toBe("held");
      // While the report transaction is held right before INSERT INTO reports, advance line and erase the message!
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");
      const step = await eraseChatStep(suite.pool, fr);
      expect(step.status).toBe("deleted_batch");
      expect((await one(suite.pool, "SELECT 1 FROM messages WHERE id = $1", [msgId]))).toBeUndefined();

      releaseInsert();
      const reportRes = await reportPromise;
      expect(reportRes.statusCode).toBe(204);
      const saved = (await one<{ evidence_text: string | null; evidence_sent_at: Date | null }>(
        suite.pool,
        "SELECT evidence_text, evidence_sent_at FROM reports WHERE message_id = $1",
        [msgId],
      ))!;
      expect(saved.evidence_text).toBe("keep-me-evidence");
      expect(saved.evidence_sent_at?.getTime()).toBe(origMsg.sent_at.getTime());
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("570: eraseChatStep passes transactionTimeoutMs so server statement_timeout shrinks on later statements", async () => {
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
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [fr]);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");

      const caps: number[] = [];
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
                      const m = sql.match(/^SET LOCAL statement_timeout = (\d+)$/);
                      if (m) caps.push(Number(m[1]));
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

      const res = await eraseChatStep(wrappedPool, fr);
      expect(res.status).toBe("erased");
      // Without transactionTimeoutMs, transact only emits 1 SET LOCAL per transaction (2 total).
      // With transactionTimeoutMs, each query also gets a per-statement SET LOCAL statement_timeout (>= 4 total).
      expect(caps.length).toBeGreaterThanOrEqual(4);
      expect(Math.min(...caps)).toBeLessThanOrEqual(1_000);

      // Exact 48h boundary (<=) in dueForChatEraseSql used by the final UPDATE.
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '46 hours' WHERE id = 1");
      const exactRow = await one<{ ok: boolean }>(
        suite.pool,
        `SELECT ${dueForChatEraseSql("f")} AS ok
         FROM (SELECT id, account_a, account_b, statement_timestamp() - interval '48 hours' AS removed_at FROM friendships WHERE id = $1) f`,
        [fr],
      );
      expect(exactRow?.ok).toBe(true);
    } finally {
      await app.close();
      await suite.close();
    }
  });
});
