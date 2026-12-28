// Question 4: how long close() takes when it is asked at the start of each kind of wait, with the pool's real limits and a
// lock held by another session all the while; and the same for the real server's end after SIGTERM.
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

async function measure(what, lock, stopWhen, { drained = false } = {}) {
  const suite = await isolatedDatabase();
  mine(suite.config);
  const other = createAppPool(suite.config.DATABASE_URL, 1);
  const holder = await other.connect();
  const hogs = [];
  try {
    await suite.pool.query(seedPair);
    let asked = 0, at, closing, after = [];
    const seen = (text) => {
      if (at !== undefined) after.push(text.replace(/\s+/g, " ").slice(0, 60));
      if (at === undefined && stopWhen(text, ++asked)) { at = performance.now(); closing = loop.close().then(() => performance.now() - at); }
    };
    const pool = Object.create(suite.pool, {
      query: { value: (text, values) => { seen(text); return suite.pool.query(text, values); } },
      connect: { value: async (done) => {
        if (done) return suite.pool.connect(done);
        const db = await suite.pool.connect();
        return Object.create(db, { release: { value: (e) => db.release(e) },
          query: { writable: true, value: (...args) => { seen(typeof args[0] === "string" ? args[0] : args[0].text); return db.query(...args); } } });
      } },
    });
    const words = [];
    const loop = createEraseLoop({ pool, mode: "all", consentEra: 1, warn: (w) => words.push(w) });
    await holder.query("BEGIN");
    if (lock) await holder.query(lock);
    if (drained) for (let i = 0; i < 10; i++) hogs.push(await suite.pool.connect());
    const tick = loop.tick();
    await Promise.race([tick, new Promise((r) => setTimeout(r, 30_000))]);
    const ms = await closing;
    await tick;
    console.log(`CLOSE ${what}: ${ms === undefined ? "never asked" : `${Math.round(ms)} ms`}; statements after the stop: ${after.length} ${JSON.stringify(after.slice(0, 6))}; words ${words}`);
    return ms ?? 0;
  } finally {
    hogs.forEach((db) => db.release());
    await holder.query("ROLLBACK").catch(() => undefined);
    holder.release();
    await other.end();
    await suite.close();
  }
}

const LIMIT = 16_000;
describe.concurrent("close() at the start of a wait", () => {
  it.each([
    ["the line is locked", "SELECT 1 FROM erase_line FOR UPDATE", (t) => /WITH sample/.test(t)],
    ["the chats' question meets a locked table", "LOCK TABLE friendships IN ACCESS EXCLUSIVE MODE", (t) => /^SELECT 1 FROM friendships/.test(t)],
    ["a later question meets a locked table", "LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE", (t) => /^SELECT 1 WHERE/.test(t)],
    ["a list meets a locked table", "LOCK TABLE account_erasures IN ACCESS EXCLUSIVE MODE", (t) => /AS ended/.test(t)],
    ["a chat step meets a locked row", "SELECT 1 FROM friendships FOR UPDATE", (t) => /^BEGIN/.test(t.trim())],
    ["nothing is locked, a question runs", null, (t) => /^SELECT 1 FROM friendships/.test(t)],
  ])("%s", async (what, lock, stopWhen) => {
    let begins = 0;
    // The first BEGIN is the line's.
    const when = what.startsWith("a chat step") ? (t) => stopWhen(t) && ++begins === 2 : stopWhen;
    expect(await measure(what, lock, when)).toBeLessThan(LIMIT);
  }, 90_000);

  it("the real server ends after a stop during a question that waits", async () => {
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
      await vi.waitFor(() => expect(out).toContain('"commit"'), { timeout: 60_000, interval: 100 });
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");
      // Until a question of the erasing loop waits for the lock.
      await vi.waitFor(async () => expect((await other.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
        AND wait_event_type = 'Lock' AND query LIKE 'SELECT 1 WHERE%friend_requests%' AND query NOT LIKE '%pg_stat%'`)).rowCount).toBeGreaterThan(0), { timeout: 80_000, interval: 100 });
      const at = performance.now();
      child.kill("SIGTERM");
      const code = await exited;
      console.log(`SERVER END: exit ${code} after ${Math.round(performance.now() - at)} ms; its last words ${JSON.stringify(out.trim().split("\n").slice(-4))}`);
      expect(code).toBe(0);
    } finally {
      child.kill("SIGKILL");
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
      await other.end();
      await suite.close();
    }
  }, 180_000);
});
