// J5 review, O: start and stop of the two cleaning jobs in the joined app.ts.
import { appendFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { Redis } from "../../projects/yaarian/node_modules/ioredis/built/index.js";

import { buildApp, startServer } from "../../projects/yaarian/services/backend/src/app.js";
import * as small from "../../projects/yaarian/services/backend/src/auth/small-clean.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";
import * as erase from "../../projects/yaarian/services/backend/src/safety/erase/loop.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { suite = await isolatedDatabase(); });
afterAll(async () => { await suite?.close(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const config = () => readConfig({ DEPLOY_ENV: "test", DATABASE_URL: suite.config.DATABASE_URL, REDIS_URL: suite.config.REDIS_URL, ERASING: "chats" });
const build = (extra: object = {}) => buildApp({ config: config(), redisPrefix: suite.redisPrefix, media: idleMedia, maintenance: true, ...extra });
const connections = async () => (await suite.pool.query(
  "SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name IN ('yaarian_foreground','yaarian_maintenance','yaarian_delivery','yaarian_pre_auth') AND datname = current_database()")).rows[0].n;

it.each(["small", "erase"] as const)("a close of the %s job that fails keeps neither the other nor the pools from closing, and is told", async (which) => {
  const seen: string[] = [];
  const realSmall = small.startSmallClean;
  vi.spyOn(small, "startSmallClean").mockImplementation((...args) => {
    const job = realSmall(...args);
    return { close: async () => { await job.close(); seen.push("small"); if (which === "small") throw new Error("small close failed"); } };
  });
  const realErase = erase.createEraseLoop;
  vi.spyOn(erase, "createEraseLoop").mockImplementation((options) => {
    const job = realErase(options);
    return { ...job, close: async () => { await job.close(); seen.push("erase"); if (which === "erase") throw new Error("erase close failed"); } };
  });
  const app = build();
  await app.ready();
  expect(await connections()).toBeGreaterThan(0);
  await expect(app.close()).rejects.toThrow(`${which} close failed`);
  expect(seen.sort()).toEqual(["erase", "small"]);
  await expect.poll(connections, { timeout: 3_000 }).toBe(0);
});

it("a late onReady hook, after the close began, starts neither job", async () => {
  let pinged = () => {};
  const asked = new Promise<void>((r) => { pinged = r; });
  let pong = () => {};
  const answered = new Promise<void>((r) => { pong = r; });
  vi.spyOn(Redis.prototype, "ping").mockImplementationOnce(async () => { pinged(); await answered; return "PONG"; });
  const started: string[] = [];
  const realSmall = small.startSmallClean;
  vi.spyOn(small, "startSmallClean").mockImplementation((...args) => { started.push("small"); return realSmall(...args); });
  const realErase = erase.createEraseLoop;
  vi.spyOn(erase, "createEraseLoop").mockImplementation((options) => { const job = realErase(options); return { ...job, start() { started.push("erase"); job.start(); } }; });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  const app = build({ pool: suite.pool });
  const ready = Promise.resolve(app.ready()).then(() => "ready", () => "given up");
  await asked;
  await vi.advanceTimersByTimeAsync(11_000);
  expect(await ready).toBe("given up");
  vi.useRealTimers();
  await app.close();
  pong();
  await new Promise((r) => setTimeout(r, 50));
  expect(started).toEqual([]);
});

it("measures: while a stop waits for an open request, does a new erasing turn still begin?", async () => {
  const intervals: [() => void, number][] = [];
  const real = globalThis.setInterval;
  const spy = vi.spyOn(globalThis, "setInterval").mockImplementation(((fn: () => void, ms: number) => { intervals.push([fn, ms]); return real(fn, ms); }) as typeof setInterval);
  const setup = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  const people = callPeople(setup, suite.pool);
  const [a, b] = [await people.person(), await people.person()];
  const f = await people.enabled(a, b);
  await people.block(a, b);
  await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [f]);
  let begun: number | undefined;
  const realErase = erase.createEraseLoop;
  vi.spyOn(erase, "createEraseLoop").mockImplementation((options) => { const job = realErase(options); return { ...job, start() { begun = intervals.length; job.start(); } }; });
  const app = build();
  const port = await startServer(app, 0);
  spy.mockRestore();
  const holder = await suite.pool.connect();
  try {
    await holder.query("BEGIN");
    await holder.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [a.accountId]);
    const open = fetch(`http://127.0.0.1:${port}/v1/account`, { method: "DELETE", headers: { authorization: `Bearer ${a.sessionToken}` } }).then((r) => r.status, () => 0);
    await new Promise((r) => setTimeout(r, 300));
    const closing = app.close();
    await new Promise((r) => setTimeout(r, 100));
    intervals[begun!]![0]();
    await new Promise((r) => setTimeout(r, 600));
    const gone = (await suite.pool.query("SELECT chat_erased_at IS NOT NULL AS e FROM friendships WHERE id = $1", [f])).rows[0].e;
    appendFileSync("data/j5-o/measured.log", `stop: a turn after the stop was asked, while a request is open, erased the due chat: ${gone}\n`);
    await holder.query("ROLLBACK");
    appendFileSync("data/j5-o/measured.log", `stop: the open request ended with ${await open}\n`);
    await closing;
  } finally { await holder.query("ROLLBACK"); holder.release(); await setup.close(); }
  await expect.poll(connections, { timeout: 3_000 }).toBe(0);
});
