// T-052 F6b Part 1: red tests for F-T-052-586/599, 587/600, 601, 588, 592, 603, 593/604, 594, 605, 548.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { migrate, migrationFiles, one } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { createLogging } from "../../logging.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests, testDatabaseUrl } from "../../test-db.js";
import { createEraseLoop } from "./loop.js";
import { runEraseCommand } from "./main.js";

const BACKEND_DIR = fileURLToPath(new URL("../../..", import.meta.url));
const CLI_PATH = join(BACKEND_DIR, "src/safety/erase/main.ts");
const MIGRATIONS_DIR = new URL("../../../migrations/", import.meta.url);

const deployed = (DEPLOY_ENV: string) => ({
  DEPLOY_ENV,
  DATABASE_URL: "postgres://u:p@127.0.0.1:1/none",
  REDIS_URL: "redis://127.0.0.1:1",
  DISCOVERY_CURSOR_SECRET: "a".repeat(32),
  LIVEKIT_URL: "wss://lk.example.invalid",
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
  PORT: "0",
});

async function getFriendshipId(pool: { query: <T>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }> }, a: Person, b: Person) {
  const [lo, hi] = orderedPair(a.accountId, b.accountId);
  return (await pool.query<{ id: string }>(
    "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2",
    [lo, hi],
  )).rows[0]!.id;
}

describe("F6b start settings and logger clock (588, 594)", () => {
  it.each(["staging", "production"])("refuses to start %s without ERASING, and takes off and all (588)", (env) => {
    const start = (extra: Record<string, string>) => spawnSync(process.execPath, ["--import", "tsx", "src/index.ts"], {
      cwd: BACKEND_DIR,
      encoding: "utf8",
      timeout: 20_000,
      env: { PATH: process.env.PATH, ...deployed(env), ...extra },
    });
    expect(start({})).toMatchObject({ status: 1, stdout: "", stderr: "erasing_setting_required\n" });
    // "startup_failed" here is the database that is not there: the configuration took the setting. It does not show
    // that the program goes on with it: one that refused `all` after reading it would print the same (F-T-052-2044).
    // app-wiring.test.ts, "the real server starts with ERASING=all on a database", shows that.
    expect(start({ ERASING: "all" }).stderr).toBe("startup_failed\n");
    expect(start({ ERASING: "off" }).stderr).toBe("startup_failed\n");
  }, 60_000);

  it("warnNotice keeps rate-limiting with performance.now() even when Date.now() moves back 30 h (594)", () => {
    const lines: string[] = [];
    const logging = createLogging((l) => lines.push(l));
    let mono = 10_000;
    const realDateNow = Date.now;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => mono);
    vi.spyOn(Date, "now").mockImplementation(() => realDateNow());
    try {
      logging.warnNotice("erase_waits_for_clock");
      // Wall clock jumps back 30 hours, monotonic clock moves forward 70 seconds -> MUST log again!
      vi.spyOn(Date, "now").mockImplementation(() => realDateNow() - 30 * 3600_000);
      mono += 70_000;
      logging.warnNotice("erase_waits_for_clock");
      expect(lines).toEqual([
        '{"error":"erase_waits_for_clock"}\n',
        '{"error":"erase_waits_for_clock"}\n',
      ]);
    } finally {
      perfSpy.mockRestore();
      vi.restoreAllMocks();
    }
  });
});

describe.skipIf(skipDbTests)("F6b loop, logger, CLI and 042 rollback (586/599, 587/600, 601, 592, 603, 593/604, 605, 548)", { timeout: 60_000 }, () => {
  it("writes erase_waits_for_clock, erase_late and erase_failed through createLogging, even while the line stands (586/599, 587/600)", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    const lines: string[] = [];
    const logging = createLogging((l) => lines.push(l));
    try {
      const l = await people.person();
      const d = await people.person();
      const req = await people.askFriend(l, d);
      await people.send("POST", `/v1/friend-requests/${req.id}/actions`, d, { requestId: req.id, action: "accept" });
      const fr = await getFriendshipId(suite.pool, l, d);
      await people.block(l, d);
      // Chat ended 100 h ago, line stalled at 108 h ago (waiting for clock).
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '100 hours' WHERE id = $1", [fr]);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '108 hours' WHERE id = 1");

      const loop = createEraseLoop({
        pool: suite.pool,
        mode: "chats",
        warn: logging.warnNotice,
        pause: async () => undefined,
      });
      await loop.tick();
      await loop.close();
      expect(lines).toContain('{"error":"erase_waits_for_clock"}\n');
      expect(lines).toContain('{"error":"erase_late"}\n');

      // Check also sees late=1, oldest_hours ~ 100, clock/line/would_move_hours, and exits 1.
      const out: string[] = [];
      expect(await runEraseCommand(suite.pool, ["check"], (s) => out.push(s))).toBe(1);
      const text = out.join("\n");
      expect(text).toMatch(/late=1/);
      expect(text).toMatch(/clock=/);
      expect(text).toMatch(/line=/);
      expect(text).toMatch(/would_move_hours=/);
      expect(text).toMatch(/oldest_hours=100\./);

      // Missing erase_line row -> fixed word and exit 1.
      await suite.pool.query("DELETE FROM erase_line");
      const missingOut: string[] = [];
      expect(await runEraseCommand(suite.pool, ["check"], (s) => missingOut.push(s))).toBe(1);
      expect(missingOut.join("\n")).toMatch(/missing_line/);
      expect(missingOut.join("\n")).toMatch(/erase_waits_for_clock/);

      // Broken pool triggers erase_failed through real createLogging.
      const badLines: string[] = [];
      const badLog = createLogging((l) => badLines.push(l));
      const badLoop = createEraseLoop({
        pool: { query: async () => { throw new Error("boom"); }, connect: async () => { throw new Error("boom"); } } as never,
        mode: "chats",
        warn: badLog.warnNotice,
      });
      await badLoop.tick();
      await badLoop.close();
      expect(badLines).toEqual(['{"error":"erase_failed"}\n']);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("counts sign_in_hash older than 25 hours in check and exits 1 (601), and requires --yes for go-on (592)", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const suite = await isolatedDatabase();
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    const people = callPeople(app, suite.pool);
    try {
      const d = await people.person();
      expect((await people.send("DELETE", "/v1/account", d)).statusCode).toBe(200);
      // sign_in_kept_until = asked_at + 24h; older than 25h means kept_until < now - 1h.
      await suite.pool.query(
        "UPDATE account_erasures SET sign_in_kept_until = clock_timestamp() - interval '2 hours' WHERE account_id = $1",
        [d.accountId],
      );
      const out: string[] = [];
      expect(await runEraseCommand(suite.pool, ["check"], (s) => out.push(s))).toBe(1);
      expect(out.join("\n")).toMatch(/old_hashes=1/);

      // go-on without --yes previews and does NOT move the line.
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '73 hours' WHERE id = 1");
      const before = (await one<{ line: Date }>(suite.pool, "SELECT line FROM erase_line WHERE id = 1"))!.line;
      const preview: string[] = [];
      expect(await runEraseCommand(suite.pool, ["go-on"], (s) => preview.push(s))).toBe(0);
      expect(preview.join("\n")).toMatch(/would_move_hours=/);
      expect(preview.join("\n")).toMatch(/--yes/);
      const afterPreview = (await one<{ line: Date }>(suite.pool, "SELECT line FROM erase_line WHERE id = 1"))!.line;
      expect(afterPreview.getTime()).toBe(before.getTime());

      // go-on --yes moves the line.
      const moved: string[] = [];
      expect(await runEraseCommand(suite.pool, ["go-on", "--yes"], (s) => moved.push(s))).toBe(0);
      expect(moved.join("\n")).toMatch(/^status=ok /);
      const afterYes = (await one<{ line: Date }>(suite.pool, "SELECT line FROM erase_line WHERE id = 1"))!.line;
      expect(afterYes.getTime()).toBeGreaterThan(before.getTime() + 24 * 3600_000 - 5000);
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("refuses extra args like go-on --help before opening a db, rejects invalid settings with fixed word, and works through a symlink (603, 593/604)", () => {
    // Surplus arg refused even with bogus DATABASE_URL (no connection opened).
    const help = spawnSync(process.execPath, ["--import", "tsx", CLI_PATH, "go-on", "--help"], {
      env: { PATH: process.env.PATH, DEPLOY_ENV: "test", DATABASE_URL: "not-a-url" },
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(help.status).toBe(1);
    expect(help.stdout).toMatch(/usage:/);

    // Invalid settings: fixed word, no stack trace.
    const badCfg = spawnSync(process.execPath, ["--import", "tsx", CLI_PATH, "check"], {
      env: { PATH: process.env.PATH, DEPLOY_ENV: "test", ERASING: "every" },
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(badCfg.status).toBe(1);
    expect(badCfg.stderr).not.toContain("at ");
    expect(badCfg.stderr.trim()).toBe("settings_invalid");

    // Through a symlink: must NOT silently exit 0!
    const dir = mkdtempSync(join(tmpdir(), "yaarian-erase-link-"));
    try {
      const link = join(dir, "main.ts");
      symlinkSync(CLI_PATH, link);
      const viaLink = spawnSync(process.execPath, ["--import", "tsx", link, "bogus"], {
        env: { PATH: process.env.PATH, DEPLOY_ENV: "test" },
        encoding: "utf8",
        timeout: 10_000,
      });
      expect(viaLink.status).toBe(1);
      expect(viaLink.stdout).toMatch(/usage:/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not start a step if closed while dueCandidates is in flight (605)", async () => {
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
      await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [fr]);
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");

      let closePromise: Promise<void> | undefined;
      let triggered = false;
      const ref: { close?: () => Promise<void> } = {};
      const wrappedPool = Object.create(suite.pool) as typeof suite.pool;
      const origQuery = suite.pool.query.bind(suite.pool);
      wrappedPool.query = (async (...args: Parameters<typeof origQuery>) => {
        const res = await origQuery(...args);
        const sql = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string })?.text ?? "";
        if (!triggered && sql.includes("SELECT f.id")) {
          triggered = true;
          closePromise = ref.close?.();
        }
        return res;
      }) as typeof origQuery;

      const loop = createEraseLoop({
        pool: wrappedPool,
        mode: "chats",
        warn: () => undefined,
        pause: async () => undefined,
      });
      ref.close = () => loop.close();
      await loop.tick();
      await closePromise;
      expect(triggered).toBe(true);
      expect((await one<{ chat_erased_at: Date | null }>(suite.pool, "SELECT chat_erased_at FROM friendships WHERE id = $1", [fr]))?.chat_erased_at).toBeNull();
    } finally {
      await app.close();
      await suite.close();
    }
  });

  it("createEraseLoop default clock uses performance.now() even when Date.now() jumps back 30 h (594)", async () => {
    const suite = await isolatedDatabase();
    const words: string[] = [];
    let mono = 10_000;
    const realDateNow = Date.now;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => mono);
    vi.spyOn(Date, "now").mockImplementation(() => realDateNow());
    try {
      await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '73 hours' WHERE id = 1");
      const loop = createEraseLoop({ pool: suite.pool, mode: "off", warn: (w) => words.push(w), pause: async () => undefined });
      await loop.tick();
      vi.spyOn(Date, "now").mockImplementation(() => realDateNow() - 30 * 3600_000);
      mono += 70_000;
      await loop.tick();
      await loop.close();
      expect(words).toEqual(["erase_waits_for_clock", "erase_waits_for_clock"]);
    } finally {
      perfSpy.mockRestore();
      vi.restoreAllMocks();
      await suite.close();
    }
  });

  it("leaves nothing changed and keeps 042 out of schema_migrations when migrate() hits a lock timeout, and succeeds once released (548)", async () => {
    const url = await testDatabaseUrl();
    const schema = newOpaqueId("suite").toLowerCase().replaceAll("-", "_");
    const owner = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
    await owner.query(`CREATE SCHEMA ${schema}`);
    url.searchParams.set("options", `-c search_path=${schema}`);
    const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
    const migUrl = new URL(url.href);
    migUrl.searchParams.set("options", `-c search_path=${schema} -c lock_timeout=100`);
    const migPool = new Pool({ connectionString: migUrl.href, connectionTimeoutMillis: 2500 });
    const holder = await pool.connect();
    try {
      const files = (await migrationFiles(MIGRATIONS_DIR)).filter((f) => Number(f.slice(0, 3)) <= 41);
      await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY)");
      for (const file of files) {
        await pool.query(readFileSync(new URL(file, MIGRATIONS_DIR), "utf8"));
        await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }

      await holder.query("BEGIN");
      await holder.query("LOCK TABLE accounts IN ACCESS SHARE MODE");
      await expect(migrate(migPool, MIGRATIONS_DIR)).rejects.toThrow(/lock timeout/i);
      await holder.query("COMMIT");

      // Nothing from 042 was left behind and 042 is not recorded in schema_migrations.
      expect(await one(pool, "SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'erase_line'", [schema])).toBeUndefined();
      expect(await one(pool, "SELECT 1 FROM schema_migrations WHERE filename = '042_erase_ground.sql'")).toBeUndefined();
      // Now succeeds cleanly with server stopped.
      await migrate(pool, MIGRATIONS_DIR);
      expect(await one(pool, "SELECT 1 FROM erase_line WHERE id = 1")).toBeTruthy();
      expect(await one(pool, "SELECT 1 FROM schema_migrations WHERE filename = '042_erase_ground.sql'")).toBeTruthy();
    } finally {
      holder.release();
      await migPool.end();
      await pool.end();
      await owner.query(`DROP SCHEMA ${schema} CASCADE`);
      await owner.end();
    }
  });
});
