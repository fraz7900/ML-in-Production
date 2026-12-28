// T-052 F6 closings: failing-pair reordering & rate limit, concurrent loops + stop/restart on 1,200 messages,
// `off` mode over 10 injected minutes, and real CLI subprocesses from src/safety/erase/main.ts.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { one } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { createEraseLoop, type EraseLogWord } from "./loop.js";

const CLI_PATH = fileURLToPath(new URL("./main.ts", import.meta.url));

async function getFriendshipId(pool: { query: <T>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> }, a: Person, b: Person) {
  const [lo, hi] = orderedPair(a.accountId, b.accountId);
  return (await pool.query<{ id: string }>(
    "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
    [lo, hi],
  )).rows[0]!.id;
}

describe.skipIf(skipDbTests)("F6 closings", { timeout: 60_000 }, () => {
  it("moves a failing pair to the end, erases the others in the same minute, retries later, and rate-limits erase_failed", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    const words: EraseLogWord[] = [];
    let clockMs = 1_000_000;
    try {
      const l = await people.person();
      const dFail = await people.person();
      const dOk = await people.person();
      const makeDue = async (d: Person, ageHours: number) => {
        const req = await people.askFriend(l, d);
        await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
        const fr = await getFriendshipId(suite.pool, l, d);
        await people.block(l, d);
        await suite.pool.query(`UPDATE friendships SET removed_at = clock_timestamp() - interval '${ageHours} hours' WHERE id = $1`, [fr]);
        return fr;
      };
      // dFail is older so it is picked first.
      const frFail = await makeDue(dFail, 55);
      const frOk = await makeDue(dOk, 50);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");

      const loop = createEraseLoop({
        pool: suite.pool,
        mode: "chats",
        warn: (w) => words.push(w),
        now: () => clockMs,
        pause: async () => undefined,
      });
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT 1 FROM friendships WHERE id = $1 FOR UPDATE", [frFail]);
        // Same minute: dFail hits 250 ms lock timeout, dOk MUST still be erased.
        await loop.tick();
        clockMs += 20_000;
        await loop.tick();
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
      expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [frOk]))?.chat_erased_at).toBeInstanceOf(Date);
      expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [frFail]))?.chat_erased_at).toBeNull();
      // Fixed word only, at most once per 60 s.
      expect(words).toEqual(["erase_failed"]);

      // Once cause is gone, a later tick retries and erases frFail.
      clockMs += 61_000;
      await loop.tick();
      expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [frFail]))?.chat_erased_at).toBeInstanceOf(Date);
      await loop.close();
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("handles two loops and a stop mid-pair on 1,200 messages, restarts cleanly, and moves line in off mode over 10 injected minutes", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    let clockMs = 2_000_000;
    try {
      const l = await people.person();
      const d = await people.person();
      const req = await people.askFriend(l, d);
      await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, l, d);
      await suite.pool.query(
        `INSERT INTO messages (id, friendship_id, sender, text, sent_at)
         SELECT 'msg_' || substr(md5($1 || ':' || g::text), 1, 24), $1, $2, 'b' || g, now() - (g || ' seconds')::interval
         FROM generate_series(1, 1200) AS g`,
        [fr, d.accountId],
      );
      await people.block(l, d);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '49 hours' WHERE id = 1");

      // Off mode over 10 injected minutes: line moves, nothing erased.
      const offLoop = createEraseLoop({ pool: suite.pool, mode: "off", warn: () => undefined, now: () => clockMs, pause: async () => undefined });
      const lineStart = (await one<{ line: Date }>(suite.pool, "SELECT line FROM erase_line WHERE id = 1"))!.line;
      for (let m = 0; m < 10; m++) {
        clockMs += 60_000;
        await offLoop.tick();
      }
      await offLoop.close();
      const lineEnd = (await one<{ line: Date }>(suite.pool, "SELECT line FROM erase_line WHERE id = 1"))!.line;
      expect(lineEnd.getTime()).toBeGreaterThan(lineStart.getTime());
      expect((await one<{ c: number }>(suite.pool, "SELECT count(*)::int AS c FROM messages WHERE friendship_id = $1", [fr]))!.c).toBe(1200);

      // Two loops at once; stop loopA on first pause (mid-pair); nothing half-done; restart finishes.
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [fr]);
      await suite.pool.query("UPDATE erase_line SET line = (SELECT removed_at FROM friendships WHERE id = $1) + interval '1 hour' WHERE id = 1", [fr]);
      let stopA: (() => void) | undefined;
      const loopA = createEraseLoop({
        pool: suite.pool,
        mode: "chats",
        warn: () => undefined,
        now: () => clockMs,
        pause: async () => { queueMicrotask(() => stopA?.()); },
      });
      const closePromise = new Promise<void>((resolve) => {
        stopA = () => { stopA = undefined; void loopA.close().then(resolve); };
      });
      const loopB = createEraseLoop({ pool: suite.pool, mode: "chats", warn: () => undefined, now: () => clockMs, pause: async () => undefined });
      const tickA = loopA.tick().finally(() => stopA?.());
      await Promise.all([tickA, loopB.tick(), closePromise]);
      await loopB.close();

      // Restart finishes cleanly with 0 messages and chat_erased_at set.
      const restart = createEraseLoop({ pool: suite.pool, mode: "chats", warn: () => undefined, now: () => clockMs, pause: async () => undefined });
      await restart.tick();
      await restart.close();
      expect((await one<{ c: number }>(suite.pool, "SELECT count(*)::int AS c FROM messages WHERE friendship_id = $1", [fr]))!.c).toBe(0);
      expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [fr]))?.chat_erased_at).toBeInstanceOf(Date);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("runs src/safety/erase/main.ts as a real process for check, dry-run, go-on, wrong arg and missing db", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    const run = (args: string | string[], dbUrl = suite.config.DATABASE_URL) => spawnSync(
      process.execPath,
      ["--import", "tsx", CLI_PATH, ...(Array.isArray(args) ? args : [args])],
      { env: { ...process.env, DEPLOY_ENV: "test", ERASING: "chats", DATABASE_URL: dbUrl }, encoding: "utf8", timeout: 10_000 },
    );
    try {
      const l = await people.person();
      const d = await people.person();
      const req = await people.askFriend(l, d);
      await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, l, d);
      await suite.pool.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ('msg_cli_0000000000000001', $1, $2, 'TOP_SECRET_CLI', now())", [fr, d.accountId]);
      await people.block(l, d);
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '65 hours' WHERE id = $1", [fr]);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");

      const dry = run("dry-run");
      expect(dry.status).toBe(0);
      expect(dry.stdout.trim().split("\n")[0]).toBe("due_chats=1 due_messages=1");
      expect(dry.stdout).toContain("\nerasing=chats\n"); // the command's own setting reaches the report
      expect(dry.stdout).not.toContain("TOP_SECRET_CLI");
      expect(dry.stdout).not.toContain(d.accountId);
      expect(dry.stdout).not.toContain(d.handle);

      const chk = run("check");
      expect(chk.status).toBe(1);
      expect(chk.stdout.trim()).toMatch(/due=1 late=1 old_hashes=0 waiting_for_clock=false oldest_hours=/);
      expect(chk.stdout).not.toContain(d.handle);

      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '73 hours' WHERE id = 1");
      const beforeMove = (await one<{ line: Date }>(suite.pool, "SELECT line FROM erase_line WHERE id = 1"))!.line;
      const go = run("go-on", suite.config.DATABASE_URL);
      expect(go.status).toBe(0);
      expect(go.stdout.trim()).toMatch(/^status=preview /);
      const afterPreview = (await one<{ line: Date }>(suite.pool, "SELECT line FROM erase_line WHERE id = 1"))!.line;
      expect(afterPreview.getTime()).toBe(beforeMove.getTime());

      const goYes = run(["go-on", "--yes"], suite.config.DATABASE_URL);
      expect(goYes.status).toBe(0);
      expect(goYes.stdout.trim()).toMatch(/^status=ok /);
      const afterYes = (await one<{ line: Date }>(suite.pool, "SELECT line FROM erase_line WHERE id = 1"))!.line;
      expect(afterYes.getTime()).toBeGreaterThan(beforeMove.getTime() + 24 * 3600_000 - 5000);

      const bad = run("bogus");
      expect(bad.status).toBe(1);
      expect(bad.stdout.trim()).toBe("usage: erase check | dry-run | go-on [--yes]");

      const noDb = run("check", "postgres://127.0.0.1:1/none");
      expect(noDb.status).toBe(1);
      expect(noDb.stderr.trim()).toBe("erase_failed");
    } finally {
      await app.close();
      await suite.close();
    }
  });
});
