// T-052 F6b Part 2: holding tests (no product code changes) for:
// 550/538/539 (single definition scan incl. word-for-word copy; staff/read.ts known exception),
// 556/563 (microsecond boundary table on both report paths and chat step),
// 564 (real POST /v1/reports paused after read while message is erased),
// 570/579 (final recount prevents marking non-empty chat erased),
// 589/606 (oldest-first order, off mode on a genuinely due chat, app.ts wires start/close).
import { newOpaqueId } from "@yaarian/shared";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { one } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { eraseChatStep } from "./chat-step.js";
import { createEraseLoop } from "./loop.js";

async function walkTs(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const out: string[] = [];
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walkTs(full));
    else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

async function getFriendshipId(pool: { query: <T>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> }, a: Person, b: Person) {
  const [lo, hi] = orderedPair(a.accountId, b.accountId);
  return (await pool.query<{ id: string }>(
    "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
    [lo, hi],
  )).rows[0]!.id;
}

describe("F6b Part 2 static guards (550/538/539, 589/606)", () => {
  it("flags any copy of the permanent-end condition outside safety/erase/ended.ts (staff/read.ts is the one known exception)", async () => {
    const srcRoot = new URL("../../", import.meta.url).pathname;
    const files = await walkTs(srcRoot);
    const matches: string[] = [];
    for (const file of files) {
      if (file.endsWith("/safety/erase/ended.ts")) continue;
      const text = await readFile(file, "utf8");
      if (/\bremoved_at\b/.test(text) && /\bclosed_at\b/.test(text) && /\basked_at\b/.test(text)) {
        matches.push(file.slice(srcRoot.length));
      }
    }
    expect(matches).toEqual(["staff/read.ts"]);
  });

  it("app.ts wires createEraseLoop with config.ERASING, calls start() in onReady and close() in onClose (589/606)", async () => {
    const appSrc = await readFile(new URL("../../app.ts", import.meta.url), "utf8");
    expect(appSrc).toContain("createEraseLoop({ pool: maintenancePool, mode: config.ERASING, warn: logging.warnNotice })");
    expect(appSrc).toContain("eraseLoop?.start()");
    expect(appSrc).toContain("await eraseLoop?.close()");
  });
});

describe.skipIf(skipDbTests)("F6b Part 2 database holding tests (556/563, 564, 570/579, 589/606)", { timeout: 60_000 }, () => {
  it("enforces exact microsecond boundary for report (message and call) and chat step (556/563)", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const table = [
        { offset: "-1 microsecond", reportStatus: 404, stepStatus: "deleted_batch" },
        { offset: "0 microseconds", reportStatus: 204, stepStatus: "not_due" },
        { offset: "+1 microsecond", reportStatus: 204, stepStatus: "not_due" },
      ] as const;

      for (const row of table) {
        const d = await people.person();
        const req = await people.askFriend(l, d);
        await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
        const fr = await getFriendshipId(suite.pool, l, d);
        const msgId = newOpaqueId("msg");
        const callId = newOpaqueId("call");
        await suite.pool.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1,$2,$3,'edge',now())", [msgId, fr, d.accountId]);
        await suite.pool.query("INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES ($1,$2,$3,$4,'ended',now(),now())", [callId, fr, d.accountId, l.accountId]);
        await people.block(l, d);
        await suite.pool.query(
          `UPDATE friendships SET removed_at = (SELECT line FROM erase_line WHERE id = 1) + interval '${row.offset}' WHERE id = $1`,
          [fr],
        );

        const rMsg = await people.send("POST", "/v1/reports", l, { targetAccountId: d.accountId, context: "chat", category: "harassment", messageId: msgId });
        const rCall = await people.send("POST", "/v1/reports", l, { targetAccountId: d.accountId, context: "call", category: "harassment", callId });
        expect(rMsg.statusCode, `msg ${row.offset}`).toBe(row.reportStatus);
        expect(rCall.statusCode, `call ${row.offset}`).toBe(row.reportStatus);
        expect((await eraseChatStep(suite.pool, fr)).status, `step ${row.offset}`).toBe(row.stepStatus);
      }
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("keeps copy when real POST /v1/reports pauses after reading the message while eraseChatStep deletes it (564)", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    let releaseInsert!: () => void;
    let sawRead!: () => void;
    const readReached = new Promise<void>((r) => { sawRead = r; });
    const insertGate = new Promise<void>((r) => { releaseInsert = r; });
    let paused = false;

    const origConnect = suite.pool.connect.bind(suite.pool);
    const wrappedPool = new Proxy(suite.pool, {
      get(target, prop) {
        if (prop === "connect") {
          return async () => {
            const client = await origConnect();
            const origQuery = client.query.bind(client);
            const wrappedClient = new Proxy(client, {
              get(c, cp) {
                if (cp === "query") {
                  return (request: unknown, values?: unknown) => {
                    const text = typeof request === "string" ? request : (request as { text?: string })?.text ?? "";
                    if (!paused && text.includes("INSERT INTO reports")) {
                      paused = true;
                      sawRead();
                      return insertGate.then(() =>
                        values !== undefined ? origQuery(request as string, values as unknown[]) : origQuery(request as string));
                    }
                    return values !== undefined ? origQuery(request as string, values as unknown[]) : origQuery(request as string);
                  };
                }
                const v = Reflect.get(c, cp, c);
                return typeof v === "function" ? v.bind(c) : v;
              },
            });
            return wrappedClient;
          };
        }
        const v = Reflect.get(target, prop, target);
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    const app = buildApp({ config: suite.config, pool: wrappedPool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const d = await people.person();
      const req = await people.askFriend(l, d);
      await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, l, d);
      const msgId = newOpaqueId("msg");
      await suite.pool.query(
        "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1,$2,$3,'real route copy','2026-06-01T10:00:00.123456Z')",
        [msgId, fr, d.accountId],
      );
      await people.block(l, d);

      const reportPromise = people.send("POST", "/v1/reports", l, {
        targetAccountId: d.accountId,
        context: "chat",
        category: "harassment",
        messageId: msgId,
      });
      await readReached;
      // Erase message and mark chat erased on a direct non-spied client.
      const cleaner = await origConnect();
      try {
        await cleaner.query("DELETE FROM messages WHERE id = $1", [msgId]);
        await cleaner.query("UPDATE friendships SET chat_erased_at = clock_timestamp() WHERE id = $1", [fr]);
      } finally {
        cleaner.release();
      }
      releaseInsert();
      expect((await reportPromise).statusCode).toBe(204);

      const saved = await one<{ message_id: string; evidence_text: string; evidence_sent_at: string }>(
        suite.pool,
        "SELECT message_id, evidence_text, evidence_sent_at::text FROM reports WHERE reporter = $1",
        [l.accountId],
      );
      expect(saved?.message_id).toBe(msgId);
      expect(saved?.evidence_text).toBe("real route copy");
      expect(saved?.evidence_sent_at).toContain("10:00:00.123456");
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("refuses to mark chat_erased_at when a message appears before the final UPDATE (570/579)", async () => {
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
      await people.block(l, d);
      await suite.pool.query("UPDATE friendships SET removed_at = (SELECT line FROM erase_line WHERE id = 1) - interval '1 hour' WHERE id = $1", [fr]);

      const origConnect = suite.pool.connect.bind(suite.pool);
      let injected = false;
      const wrappedPool = new Proxy(suite.pool, {
        get(target, prop) {
          if (prop === "connect") {
            return async () => {
              const client = await origConnect();
              const origQuery = client.query.bind(client);
              return new Proxy(client, {
                get(c, cp) {
                  if (cp === "query") {
                    return (request: unknown, values?: unknown) => {
                      const text = typeof request === "string" ? request : (request as { text?: string })?.text ?? "";
                      if (!injected && text.includes("UPDATE friendships f")) {
                        injected = true;
                        return origConnect().then(async (writer) => {
                          try {
                            await writer.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1,$2,$3,'late msg',now())", [newOpaqueId("msg"), fr, d.accountId]);
                          } finally {
                            writer.release();
                          }
                          return values !== undefined ? origQuery(request as string, values as unknown[]) : origQuery(request as string);
                        });
                      }
                      return values !== undefined ? origQuery(request as string, values as unknown[]) : origQuery(request as string);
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
      const result = await eraseChatStep(wrappedPool, fr);
      expect(injected).toBe(true);
      expect(result.status).toBe("messages_remain");
      expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [fr]))?.chat_erased_at).toBeNull();
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("erases oldest due pair first and keeps a genuinely due chat untouched in off mode (589/606)", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const l = await people.person();
      const dOld = await people.person();
      const dNew = await people.person();
      const setup = async (d: Person, ageHours: number) => {
        const req = await people.askFriend(l, d);
        await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
        const fr = await getFriendshipId(suite.pool, l, d);
        await suite.pool.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1,$2,$3,'x',now())", [newOpaqueId("msg"), fr, d.accountId]);
        await people.block(l, d);
        await suite.pool.query(`UPDATE friendships SET removed_at = clock_timestamp() - interval '${ageHours} hours' WHERE id = $1`, [fr]);
        return fr;
      };
      const frOld = await setup(dOld, 70);
      const frNew = await setup(dNew, 55);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");

      // off mode MUST NOT erase either genuinely due chat.
      const offLoop = createEraseLoop({ pool: suite.pool, mode: "off", warn: () => undefined, pause: async () => undefined });
      await offLoop.tick();
      await offLoop.close();
      expect((await one<{ c: number }>(suite.pool, "SELECT count(*)::int AS c FROM messages WHERE friendship_id = ANY($1)", [[frOld, frNew]]))!.c).toBe(2);

      // With budget allowing only 1 step (pause advances clock past budget), ONLY frOld's message is deleted!
      let clockMs = 1000;
      const chatsLoop = createEraseLoop({
        pool: suite.pool,
        mode: "chats",
        warn: () => undefined,
        now: () => clockMs,
        budgetMs: 100,
        pause: async () => { clockMs += 500; },
      });
      await chatsLoop.tick();
      await chatsLoop.close();
      expect((await one<{ c: number }>(suite.pool, "SELECT count(*)::int AS c FROM messages WHERE friendship_id = $1", [frOld]))!.c).toBe(0);
      expect((await one<{ c: number }>(suite.pool, "SELECT count(*)::int AS c FROM messages WHERE friendship_id = $1", [frNew]))!.c).toBe(1);
    } finally {
      await app.close();
      await suite.close();
    }
  });
});
