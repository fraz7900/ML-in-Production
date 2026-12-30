// T-052 F6: tests for ERASING config switch, erase loop (injected clock, no real sleeps),
// operator CLI (check, dry-run, go-on), and POST /v1/blocks during the final UPDATE friendships (F-T-052-477).
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { readConfig } from "../../config.js";
import { one } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { CHAT_ERASE_PAUSE_MS } from "./chat-step.js";
import { createEraseLoop, type EraseLogWord } from "./loop.js";
import { runEraseCommand } from "./main.js";

async function getFriendshipId(pool: { query: <T>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> }, a: Person, b: Person) {
  const [lo, hi] = orderedPair(a.accountId, b.accountId);
  return (await pool.query<{ id: string }>(
    "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
    [lo, hi],
  )).rows[0]!.id;
}

describe("ERASING config switch (T-052 F6)", () => {
  it("defaults to off in development and test, requires explicit value in staging/production, accepts all", () => {
    expect(readConfig({ DEPLOY_ENV: "development" })).toMatchObject({ ERASING: "off", erasingSettingMissing: false });
    expect(readConfig({ DEPLOY_ENV: "test" })).toMatchObject({ ERASING: "off", erasingSettingMissing: false });
    expect(readConfig({ DEPLOY_ENV: "development", ERASING: "chats" })).toMatchObject({ ERASING: "chats", erasingSettingMissing: false });
    expect(readConfig({ DEPLOY_ENV: "development", ERASING: "all" })).toMatchObject({ ERASING: "all", erasingSettingMissing: false });
    expect(readConfig({ DEPLOY_ENV: "test", ERASING: "all" })).toMatchObject({ ERASING: "all", erasingSettingMissing: false });
    expect(() => readConfig({ DEPLOY_ENV: "test", ERASING: "every" })).toThrow();

    const baseStaging = {
      DEPLOY_ENV: "staging",
      DATABASE_URL: "postgres://u:p@db.example/yaarian",
      REDIS_URL: "redis://redis.example:6379",
      DISCOVERY_CURSOR_SECRET: "a".repeat(32),
      LIVEKIT_URL: "wss://lk.example",
      LIVEKIT_API_KEY: "k".repeat(32),
      LIVEKIT_API_SECRET: "s".repeat(32),
      LIVEKIT_WEBHOOK_ENABLED: "true",
      LIVEKIT_WEBHOOK_PORT: "3001",
      LIVEKIT_ROOM_SCOPE: "exclusive",
      LIVEKIT_SWEEP_ENABLED: "false",
      CALL_OCCUPANCY_ENABLED: "false",
      CONSENT_ERA: "1",
      INVITATION_REQUIRED: "true",
      FRIEND_CALLS_ENABLED: "false",
    };
    expect(readConfig(baseStaging)).toMatchObject({ ERASING: "off", erasingSettingMissing: true });
    expect(readConfig({ ...baseStaging, ERASING: "chats" })).toMatchObject({ ERASING: "chats", erasingSettingMissing: false });
    expect(readConfig({ ...baseStaging, ERASING: "all" })).toMatchObject({ ERASING: "all", erasingSettingMissing: false });
  });

  it.each(["ALL", "All", " all", "all ", "all,chats", ""])(
    "refuses the start for %j: only the exact word switches erasing on (F-T-052-1902)", (word) => {
      expect(() => readConfig({ DEPLOY_ENV: "test", ERASING: word })).toThrow();
    });
});

describe.skipIf(skipDbTests)("erase loop and CLI (T-052 F6)", { timeout: 60_000 }, () => {
  it("advances line in off mode without erasing, emits erase_waits_for_clock at most once a minute", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    const words: EraseLogWord[] = [];
    let clockMs = 1_000_000;
    try {
      const l = await people.person();
      const d = await people.person();
      const req = await people.askFriend(l, d);
      await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, l, d);
      await suite.pool.query(
        "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ('msg_off_0000000000000001', $1, $2, 'keep', now())",
        [fr, d.accountId],
      );
      await people.block(l, d);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '49 hours' WHERE id = 1");
      const before = (await one<{ line: Date }>(suite.pool, "SELECT line FROM erase_line WHERE id = 1"))!.line;

      const loop = createEraseLoop({
        pool: suite.pool,
        mode: "off",
        warn: (w) => words.push(w),
        now: () => clockMs,
        pause: async () => undefined,
      });
      await loop.tick();
      const after = (await one<{ line: Date }>(suite.pool, "SELECT line FROM erase_line WHERE id = 1"))!.line;
      expect(after.getTime()).toBeGreaterThan(before.getTime());
      // Still not erased because mode is off.
      const msgCount = (await one<{ c: number }>(suite.pool, "SELECT count(*)::int AS c FROM messages WHERE friendship_id = $1", [fr]))!.c;
      expect(msgCount).toBe(1);

      // Clock jumped ahead > 24h: emits erase_waits_for_clock at most once per 60s.
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '73 hours' WHERE id = 1");
      await loop.tick();
      clockMs += 30_000;
      await loop.tick();
      expect(words).toEqual(["erase_waits_for_clock"]);
      clockMs += 31_000;
      await loop.tick();
      expect(words).toEqual(["erase_waits_for_clock", "erase_waits_for_clock"]);
      await loop.close();
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("erases due chats oldest first with pause, emits erase_late, handles concurrent loops and CLI commands without leaking ids/names", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    const words: EraseLogWord[] = [];
    const pauses: number[] = [];
    const clockMs = 5_000_000;
    try {
      const l = await people.person();
      const d1 = await people.person();
      const d2 = await people.person();
      for (const [d, msgId, ageHours] of [[d1, "msg_late_000000000000001", 65], [d2, "msg_due_0000000000000002", 50]] as const) {
        const req = await people.askFriend(l, d);
        await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
        const fr = await getFriendshipId(suite.pool, l, d);
        await suite.pool.query(
          "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $2, $3, 'SECRET_TEXT_XYZ', now())",
          [msgId, fr, d.accountId],
        );
        await people.block(l, d);
        await suite.pool.query(
          `UPDATE friendships SET removed_at = clock_timestamp() - interval '${ageHours} hours' WHERE id = $1`,
          [fr],
        );
      }
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");

      // CLI dry-run changes nothing and prints no id/name/text.
      const dryLines: string[] = [];
      expect(await runEraseCommand(suite.pool, ["dry-run"], (s) => dryLines.push(s))).toBe(0);
      expect(dryLines[0]).toBe("due_chats=2 due_messages=2");

      // CLI check sees 2 due, 1 late (>60h), exits 1, prints no id/name/text.
      const checkLines: string[] = [];
      expect(await runEraseCommand(suite.pool, ["check"], (s) => checkLines.push(s))).toBe(1);
      const checkOut = checkLines.join("\n");
      expect(checkOut).toMatch(/due=2 late=1 old_hashes=0 waiting_for_clock=false oldest_hours=/);
      expect(checkOut).not.toContain("SECRET_TEXT_XYZ");
      expect(checkOut).not.toContain(d1.accountId);
      expect(checkOut).not.toContain(d1.handle);

      // Two loops at once erase both cleanly and emit erase_late once.
      const loopA = createEraseLoop({
        pool: suite.pool,
        mode: "chats",
        warn: (w) => words.push(w),
        now: () => clockMs,
        pause: async (ms) => { pauses.push(ms); },
      });
      const loopB = createEraseLoop({
        pool: suite.pool,
        mode: "chats",
        warn: () => undefined,
        now: () => clockMs,
        pause: async () => undefined,
      });
      await Promise.all([loopA.tick(), loopB.tick()]);
      expect(words).toContain("erase_late");
      expect(pauses).toContain(CHAT_ERASE_PAUSE_MS);
      await loopA.close();
      await loopB.close();

      const afterCheck: string[] = [];
      expect(await runEraseCommand(suite.pool, ["check"], (s) => afterCheck.push(s))).toBe(0);
      expect(afterCheck.join("\n")).toMatch(/due=0 late=0 old_hashes=0 waiting_for_clock=false oldest_hours=none/);

      // CLI go-on --yes clears forward jump > 24h.
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '73 hours' WHERE id = 1");
      const goLines: string[] = [];
      expect(await runEraseCommand(suite.pool, ["go-on", "--yes"], (s) => goLines.push(s))).toBe(0);
      expect(goLines.join("\n")).toMatch(/^status=ok before=.* after=/);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("handles POST /v1/blocks while the final UPDATE friendships is held before COMMIT (F-T-052-477)", async () => {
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
      expect((await people.send("DELETE", "/v1/account", d)).statusCode).toBe(200);
      await suite.pool.query(
        "UPDATE erase_line SET line = (SELECT closed_at FROM accounts WHERE id = $1) + interval '1 hour' WHERE id = 1",
        [d.accountId],
      );

      const updater = await suite.pool.connect();
      try {
        await updater.query("BEGIN");
        await updater.query("SET LOCAL lock_timeout = 250");
        const pid = (await updater.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
        await updater.query(
          `UPDATE friendships SET opener_asked_by = NULL, opener_prompt_id = NULL, opener_language = NULL,
           opener_interest = NULL, chat_erased_at = clock_timestamp() WHERE id = $1`,
          [fr],
        );

        const blockPromise = people.block(l, d);
        await vi.waitFor(async () => {
          const blocked = await suite.pool.query(
            "SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))",
            [pid],
          );
          expect(blocked.rows).toHaveLength(1);
        }, 5_000);

        await updater.query("COMMIT");
        expect((await blockPromise).statusCode).toBe(204);
      } finally {
        await updater.query("ROLLBACK").catch(() => undefined);
        updater.release();
      }

      const row = await one<{ chat_erased_at: Date | null; removed_at: Date | null }>(
        suite.pool,
        "SELECT chat_erased_at, removed_at FROM friendships WHERE id = $1",
        [fr],
      );
      expect(row?.chat_erased_at).toBeInstanceOf(Date);
      expect(row?.removed_at).toBeInstanceOf(Date);
    } finally {
      await app.close();
      await suite.close();
    }
  });
});
