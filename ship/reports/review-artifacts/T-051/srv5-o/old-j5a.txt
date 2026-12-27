import { createHash } from "node:crypto";
import { once } from "node:events";
import { createConnection, createServer, type Socket } from "node:net";
import { setTimeout as pause } from "node:timers/promises";

import { Redis } from "ioredis";
import { expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import { createInvitation } from "./auth/invitations.js";
import * as smallClean from "./auth/small-clean.js";
import { readConfig } from "./config.js";
import { one } from "./db.js";
import { orderedPair } from "./friends.js";
import { idleMedia } from "./pair-lock-harness.js";
import * as erasing from "./safety/erase/loop.js";
import { callPeople } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

async function databaseProxy(databaseUrl: string) {
  const url = new URL(databaseUrl);
  const clients = new Set<Socket>();
  let away = false;
  const proxy = createServer((client) => {
    if (away) {
      client.destroy();
      return;
    }
    clients.add(client);
    const upstream = createConnection({ host: url.hostname, port: Number(url.port || 5432) });
    client.on("error", () => client.destroy());
    upstream.on("error", () => upstream.destroy());
    client.once("close", () => {
      clients.delete(client);
      upstream.destroy();
    });
    upstream.once("close", () => client.destroy());
    client.pipe(upstream);
    upstream.pipe(client);
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  if (!address || typeof address === "string") throw new Error("missing database proxy port");
  const appUrl = new URL(url);
  appUrl.host = `127.0.0.1:${address.port}`;
  return {
    url: appUrl.href,
    clients,
    disconnect() {
      away = true;
      for (const client of clients) client.destroy();
    },
    reconnect() { away = false; },
    async close() {
      this.disconnect();
      proxy.close();
      await once(proxy, "close");
    },
  };
}

// The ping of the maintenance onReady hook, held until the test answers it.
function heldPing() {
  let reach!: () => void;
  let answer!: () => void;
  const asked = new Promise<void>((resolve) => { reach = resolve; });
  const pong = new Promise<void>((resolve) => { answer = resolve; });
  vi.spyOn(Redis.prototype, "ping").mockImplementationOnce(async () => { reach(); await pong; return "PONG"; });
  return { asked, answer };
}

it.skipIf(skipDbTests).each(["small cleaning", "erase loop"])(
  "601: a failing close of the %s keeps neither the other job nor the pools from closing, and is told",
  async (failing) => {
    const suite = await isolatedDatabase();
    const proxy = await databaseProxy(suite.config.DATABASE_URL);
    const closed: string[] = [];
    const told = (job: string) => {
      closed.push(job);
      if (job === failing) throw new Error(`${job} close failed`);
    };
    const startSmallClean = smallClean.startSmallClean;
    vi.spyOn(smallClean, "startSmallClean").mockImplementation((...args) => {
      const job = startSmallClean(...args);
      return { close: async () => { await job.close(); told("small cleaning"); } };
    });
    const createEraseLoop = erasing.createEraseLoop;
    vi.spyOn(erasing, "createEraseLoop").mockImplementation((options) => {
      const loop = createEraseLoop(options);
      return { ...loop, close: async () => { await loop.close(); told("erase loop"); } };
    });
    const config = readConfig({ DEPLOY_ENV: "test", DATABASE_URL: proxy.url, REDIS_URL: suite.config.REDIS_URL });
    const app = buildApp({ config, redisPrefix: suite.redisPrefix, media: idleMedia, maintenance: true });
    try {
      await app.ready();
      expect(proxy.clients.size).toBeGreaterThan(0);
      await expect(app.close()).rejects.toThrow(`${failing} close failed`);
      expect(closed.sort()).toEqual(["erase loop", "small cleaning"]);
      await expect.poll(() => proxy.clients.size).toBe(0);
    } finally {
      await app.close().catch(() => undefined); // it rejects by design: one job's close fails
      vi.restoreAllMocks();
      await proxy.close();
      await suite.close();
    }
  });

it.skipIf(skipDbTests)("602: a start hook that goes on after the close began starts neither job", async () => {
  const suite = await isolatedDatabase();
  const ping = heldPing();
  const started: string[] = [];
  const startSmallClean = smallClean.startSmallClean;
  vi.spyOn(smallClean, "startSmallClean").mockImplementation((...args) => {
    started.push("small cleaning");
    return startSmallClean(...args);
  });
  const createEraseLoop = erasing.createEraseLoop;
  vi.spyOn(erasing, "createEraseLoop").mockImplementation((options) => {
    const loop = createEraseLoop(options);
    return { ...loop, start() { started.push("erase loop"); loop.start(); } };
  });
  // Fake timers only to make Fastify give up on the hook at once.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
    maintenance: true });
  try {
    const starting = Promise.resolve(app.ready());
    const ready = starting.then(() => "ready", () => "given up");
    await Promise.race([ping.asked, starting]); // a start that fails before the ping shows its error here
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await ready).toBe("given up");
    vi.useRealTimers();
    await app.close();
    const intervals = vi.spyOn(globalThis, "setInterval");
    ping.answer();
    await new Promise((resolve) => setImmediate(resolve));
    expect(started).toEqual([]);
    expect(intervals).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
    ping.answer();
    vi.restoreAllMocks();
    await app.close();
    await suite.close();
  }
});

it.skipIf(skipDbTests)("610: a plain close during the ping leaves no interval behind", async () => {
  const suite = await isolatedDatabase();
  const ping = heldPing();
  const intervals = vi.spyOn(globalThis, "setInterval");
  const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
    maintenance: true });
  try {
    const starting = Promise.resolve(app.ready());
    const ready = starting.catch(() => undefined);
    await Promise.race([ping.asked, starting]); // a start that fails before the ping shows its error here
    const closing = app.close();
    await pause(200);
    const before = intervals.mock.results.length;
    ping.answer();
    await Promise.all([ready, closing]);
    const timers = intervals.mock.results.map((result) => result.value as NodeJS.Timeout & { _destroyed: boolean });
    expect(timers.length, "the hook went on and started its intervals").toBeGreaterThan(before);
    expect(timers.filter((timer) => !timer._destroyed)).toEqual([]);
  } finally {
    ping.answer();
    vi.restoreAllMocks();
    await app.close();
    await suite.close();
  }
});

it.skipIf(skipDbTests)("J5a starts, recovers, and closes both maintenance jobs on one pool", async () => {
  const suite = await isolatedDatabase();
  const proxy = await databaseProxy(suite.config.DATABASE_URL);
  const setup = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  const people = callPeople(setup, suite.pool);
  const logs: string[] = [];
  const timeouts = vi.spyOn(globalThis, "setTimeout");
  const intervals = vi.spyOn(globalThis, "setInterval");
  const clear = vi.spyOn(globalThis, "clearInterval");
  let cleanStartIndex = -1;
  const startSmallClean = smallClean.startSmallClean;
  const cleanStart = vi.spyOn(smallClean, "startSmallClean").mockImplementation((...args) => {
    cleanStartIndex = timeouts.mock.calls.length;
    return startSmallClean(...args);
  });
  let eraseStartIndex = -1;
  const createEraseLoop = erasing.createEraseLoop;
  const eraseCreate = vi.spyOn(erasing, "createEraseLoop").mockImplementation((options) => {
    const loop = createEraseLoop(options);
    return { ...loop, start() {
      eraseStartIndex = intervals.mock.calls.length;
      loop.start();
    } };
  });
  const config = readConfig({ DEPLOY_ENV: "test", DATABASE_URL: proxy.url, REDIS_URL: suite.config.REDIS_URL,
    ERASING: "chats" });
  const app = buildApp({ config, redisPrefix: suite.redisPrefix, media: idleMedia, maintenance: true,
    log: (line) => logs.push(line) });

  async function seed() {
    const a = await people.person();
    const b = await people.person();
    const request = await people.askFriend(a, b);
    const accepted = await people.send("POST", `/v1/friend-requests/${request.id}/actions`, b,
      { requestId: request.id, action: "accept" });
    expect(accepted.statusCode).toBe(200);
    const [lo, hi] = orderedPair(a.accountId, b.accountId);
    const friendship = (await one<{ id: string }>(suite.pool,
      "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2", [lo, hi]))!.id;
    const sent = await people.send("POST", `/v1/friendships/${friendship}/messages`, a,
      { friendshipId: friendship, text: "Due chat" });
    expect(sent.statusCode).toBe(201);
    await people.block(a, b);
    await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '50 hours' WHERE id = $1",
      [friendship]);
    const code = await createInvitation(suite.pool, 3600);
    const hash = createHash("sha256").update(code).digest("hex");
    await suite.pool.query("UPDATE invitations SET expires_at = clock_timestamp() - interval '25 hours' WHERE code_hash = $1",
      [hash]);
    return async () => ({
      chatErased: (await one<{ erased: boolean }>(suite.pool,
        "SELECT chat_erased_at IS NOT NULL AS erased FROM friendships WHERE id = $1", [friendship]))!.erased,
      messageGone: !await one(suite.pool, "SELECT 1 FROM messages WHERE friendship_id = $1", [friendship]),
      codeGone: !await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hash]),
    });
  }

  const gone = { chatErased: true, messageGone: true, codeGone: true };
  const present = { chatErased: false, messageGone: false, codeGone: false };
  let eraseTimer: NodeJS.Timeout | undefined;
  let cleanTimer: NodeJS.Timeout | undefined;
  try {
    const first = await seed();
    expect(await first()).toEqual(present);
    await startServer(app, 0);
    expect(cleanStart).toHaveBeenCalledTimes(1);
    expect(eraseCreate).toHaveBeenCalledTimes(1);
    expect(cleanStart.mock.calls[0]![0]).toBe(eraseCreate.mock.calls[0]![0].pool);
    expect(proxy.clients.size).toBeGreaterThan(0);

    // Take the callbacks the real jobs scheduled, so the test can drive a pass without waiting five minutes.
    expect(timeouts.mock.calls[cleanStartIndex]?.[1], "first small-clean pass scheduled")
      .toBe(smallClean.SMALL_CLEAN_FIRST_DELAY_MS);
    expect(intervals.mock.calls[eraseStartIndex]?.[1], "erase interval scheduled").toBe(erasing.ERASE_TICK_INTERVAL_MS);
    const eraseTick = intervals.mock.calls[eraseStartIndex]![0];
    eraseTimer = intervals.mock.results[eraseStartIndex]!.value;
    const cleanIndex = intervals.mock.calls.length;
    timeouts.mock.calls[cleanStartIndex]![0]();
    expect(intervals.mock.calls[cleanIndex]?.[1], "repeat small-clean pass scheduled").toBe(smallClean.SMALL_CLEAN_INTERVAL_MS);
    const cleanTick = intervals.mock.calls[cleanIndex]![0];
    cleanTimer = intervals.mock.results[cleanIndex]!.value;
    eraseTick();
    await expect.poll(first, { timeout: 4_000 }).toEqual(gone);

    const second = await seed();
    expect(await second()).toEqual(present);
    proxy.disconnect();
    await expect.poll(() => proxy.clients.size).toBe(0);
    cleanTick();
    eraseTick();
    await expect.poll(() => logs, { timeout: 4_000 }).toContain('{"error":"small_clean_failed"}\n');
    await expect.poll(() => logs, { timeout: 4_000 }).toContain('{"error":"erase_failed"}\n');
    expect(await second()).toEqual(present);

    proxy.reconnect();
    cleanTick();
    eraseTick();
    await expect.poll(second, { timeout: 4_000 }).toEqual(gone);
    expect(proxy.clients.size).toBeGreaterThan(0);

    const beforeClose = performance.now();
    await app.close();
    expect(performance.now() - beforeClose).toBeLessThan(4_000);
    expect(clear).toHaveBeenCalledWith(cleanTimer);
    expect(clear).toHaveBeenCalledWith(eraseTimer);
    await expect.poll(() => proxy.clients.size).toBe(0);
  } finally {
    try {
      await app.close();
    } finally {
      clearInterval(cleanTimer);
      clearInterval(eraseTimer);
      vi.restoreAllMocks();
      await setup.close();
      await proxy.close();
      await suite.close();
    }
  }
}, 20_000);
