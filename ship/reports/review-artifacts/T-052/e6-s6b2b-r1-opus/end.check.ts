// Question 4, the two cases that close.check.ts did not reach: a stop while a list waits (the lock comes just before the
// list, since the pool ends a session that is idle in a transaction for 30 s), with every connection taken for 2.4 s first;
// and the real server's end after SIGTERM while a question of ITS OWN loop waits (asked of pg_locks by this schema's table).
// @ts-nocheck
import { spawn } from "node:child_process";
import { createEraseLoop } from "@erase/loop.js";
import { createAppPool } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend";
const mine = (config) => {
  const url = new URL(config.DATABASE_URL);
  if (url.port !== "5433" || url.pathname !== "/yaarian_t052s6b2bo_test" || !url.searchParams.get("options")?.includes("suite_")) throw new Error("not my database");
};
const seedPair = `INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ('a1', 'a1', current_date, true), ('a2', 'a2', current_date, true);
  INSERT INTO friendships (id, account_a, account_b, since, removed_at) VALUES ('f1', 'a1', 'a2', now() - interval '900 hours', now() - interval '100 hours');
  UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

describe.concurrent("the end", () => {
  it("close() while a list waits for a connection and then for a lock", async () => {
    const suite = await isolatedDatabase();
    mine(suite.config);
    const other = createAppPool(suite.config.DATABASE_URL, 1);
    const holder = await other.connect();
    try {
      await suite.pool.query(seedPair);
      let closing, after = 0;
      const pool = Object.create(suite.pool, { query: { value: async (text, values) => {
        if (closing) after++;
        else if (/AS ended/.test(text)) {
          await holder.query("BEGIN");
          await holder.query("LOCK TABLE friendships IN ACCESS EXCLUSIVE MODE");
          const hogs = await Promise.all(Array.from({ length: 10 }, () => suite.pool.connect()));
          setTimeout(() => hogs.forEach((db) => db.release()), 2_400);
          const at = performance.now();
          closing = loop.close().then(() => performance.now() - at);
        }
        return suite.pool.query(text, values);
      } } });
      const words = [];
      const loop = createEraseLoop({ pool, mode: "all", consentEra: 1, warn: (w) => words.push(w) });
      await loop.tick();
      const ms = await closing;
      console.log(`CLOSE a list, no connection for 2.4 s and then a lock: ${Math.round(ms)} ms; questions and lists after the stop: ${after}; words ${words}`);
      expect(ms).toBeGreaterThan(12_000);
      expect(ms).toBeLessThan(15_500);
      expect(after).toBe(0);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
      await other.end();
      await suite.close();
    }
  }, 60_000);

  it("the real server's end while a question of its loop waits", async () => {
    const suite = await isolatedDatabase();
    mine(suite.config);
    const other = createAppPool(suite.config.DATABASE_URL, 2);
    const holder = await other.connect();
    await suite.pool.query(seedPair);
    const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: BACKEND, stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: suite.config.DATABASE_URL, REDIS_URL: suite.config.REDIS_URL,
        LIVEKIT_URL: "ws://127.0.0.1:9", PORT: "0", CONSENT_ERA: "1", ERASING: "all" } });
    let out = "";
    for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { out += d; });
    const exited = new Promise((r) => child.once("exit", r));
    try {
      const began = performance.now();
      await vi.waitFor(() => expect(out).toContain('"commit"'), { timeout: 60_000, interval: 50 });
      const started = performance.now();
      await wait(57_000);
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");
      await vi.waitFor(async () => expect((await other.query(`SELECT 1 FROM pg_locks l JOIN pg_stat_activity a USING (pid)
        WHERE NOT l.granted AND l.relation = 'friend_requests'::regclass AND a.query LIKE 'SELECT 1 WHERE%'`)).rowCount).toBeGreaterThan(0), { timeout: 20_000, interval: 50 });
      const at = performance.now();
      child.kill("SIGTERM");
      const code = await exited;
      const ms = performance.now() - at;
      console.log(`SERVER END: started in ${Math.round(started - began)} ms; the question waited ${Math.round(at - started)} ms after the start; exit ${code} after ${Math.round(ms)} ms; words ${JSON.stringify(out.trim().split("\n"))}`);
      expect(code).toBe(0);
      expect(ms).toBeGreaterThan(8_000);
      expect(ms).toBeLessThan(20_000);
    } finally {
      child.kill("SIGKILL");
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
      await other.end();
      await suite.close();
    }
  }, 180_000);
});
