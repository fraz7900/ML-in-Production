// PR #143 round-2 Opus delta probes (F-T-019-2321 / 2301 fix at 8de9871). The maintenance pool's first connect() is
// gated in memory (no database lock is held). Run from projects/yaarian/services/backend:
//   npx vitest run --root <worktree>/data/pr143-r2-opus close-r2.test.ts
// with this file copied to <worktree>/data/pr143-r2-opus/ (imports are ../../projects/yaarian/services/backend/src/...)
// and a node_modules symlink to projects/yaarian/node_modules in that folder. Needs the compose Postgres and Redis.
import { connect, createServer, Server } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import { afterEach, describe, expect, it } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";
import type { Media } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });

function gatedPool<T extends object>(pool: T) {
  let entered!: () => void;
  const enteredPromise = new Promise<void>((resolve) => { entered = resolve; });
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  let gated = true;
  const proxy = new Proxy(pool, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (key === "connect" && gated) {
        return async (...args: unknown[]) => {
          gated = false;
          entered();
          await released;
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { proxy, entered: enteredPromise, release };
}

const portOpen = (port: number) => new Promise<boolean>((resolve) => {
  const socket = connect(port, "127.0.0.1");
  socket.once("connect", () => { socket.destroy(); resolve(true); });
  socket.once("error", () => resolve(false));
});

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as { port: number };
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

const media = { rooms: async () => [], participants: async () => [], removeParticipant: async () => undefined,
  deleteRoom: async () => undefined, createRoom: async () => undefined } as unknown as Media;

async function makeApp(maintenance: boolean, gate = true) {
  const db = await isolatedDatabase();
  cleanups.push(() => db.close());
  const port = await freePort();
  const config = readConfig({ DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL, REDIS_URL: db.config.REDIS_URL,
    LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_WEBHOOK_PORT: String(port) });
  const gated = gatedPool(db.pool);
  const maintenancePool = gate ? gated.proxy : db.pool;
  const pools = { foreground: db.pool, maintenance: maintenancePool, delivery: db.pool, preAuth: db.pool };
  const app = buildApp({ config, pools, media, redisPrefix: db.redisPrefix, maintenance });
  return { app, gate: gated, port };
}

const settled = <T>(promise: Promise<T>) => {
  const state = { done: false };
  void promise.then(() => { state.done = true; }, () => { state.done = true; });
  return state;
};

describe("PR #143 round 2: close and the D-188 webhook startup", () => {
  it("round-1 sequence: after a ready() timeout, close() now waits for the pending migration, then no listener binds", async () => {
    const { app, gate, port } = await makeApp(true);
    await expect(app.ready()).rejects.toMatchObject({ code: "FST_ERR_PLUGIN_TIMEOUT" });
    const closing = app.close();
    const state = settled(closing);
    await delay(1500);
    // Documents the new contract: close is bounded by the migration (statement budget 60 s), not by Fastify.
    expect(state.done).toBe(false);
    gate.release();
    await closing;
    expect(await portOpen(port)).toBe(false); // checked at once, no grace delay
    await delay(300);
    expect(await portOpen(port)).toBe(false);
    expect(app.webhookAddress()).toBeUndefined();
    // No call or token route was added after close.
    expect(app.hasRoute({ method: "POST", url: "/v1/calls" })).toBe(false);
  }, 40_000);

  it("double close after a ready() timeout: two concurrent closes and a third later all resolve, no listener", async () => {
    const { app, gate, port } = await makeApp(true);
    await expect(app.ready()).rejects.toMatchObject({ code: "FST_ERR_PLUGIN_TIMEOUT" });
    const first = app.close();
    const second = app.close();
    await delay(200);
    gate.release();
    const results = await Promise.allSettled([first, second]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    await expect(app.close()).resolves.toBeUndefined();
    expect(await portOpen(port)).toBe(false);
  }, 40_000);

  it("double close of a started app closes the listener once and both closes resolve", async () => {
    const { app, port } = await makeApp(false, false);
    await app.ready();
    expect(await portOpen(port)).toBe(true);
    expect(app.hasRoute({ method: "POST", url: "/v1/calls" })).toBe(true); // control for the route assertions
    const results = await Promise.allSettled([app.close(), app.close()]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    await expect(app.close()).resolves.toBeUndefined();
    expect(await portOpen(port)).toBe(false);
  }, 20_000);

  it("a bind that straddles close (listen slower than the plugin timeout) is closed before close() resolves", async () => {
    const { app, port } = await makeApp(false, false);
    const original = Server.prototype.listen;
    let bindCompleted = false;
    // Delay only the webhook listener's bind past Fastify's 10 s plugin timeout.
    Server.prototype.listen = function patched(this: Server, ...args: unknown[]) {
      const first = args[0] as { port?: number } | number | undefined;
      const target = typeof first === "object" && first !== null ? first.port : first;
      if (target === port) {
        setTimeout(() => {
          this.once("listening", () => { bindCompleted = true; });
          (original as (...a: unknown[]) => unknown).apply(this, args);
        }, 11_000);
        return this;
      }
      return (original as (...a: unknown[]) => unknown).apply(this, args) as Server;
    } as typeof Server.prototype.listen;
    try {
      await expect(app.ready()).rejects.toMatchObject({ code: "FST_ERR_PLUGIN_TIMEOUT" });
      const closing = app.close();
      await closing;
      expect(bindCompleted).toBe(true); // close waited for the in-flight bind
      expect(await portOpen(port)).toBe(false); // and the bound listener was closed before close() resolved
      expect(app.webhookAddress()).toBeUndefined();
      expect(app.hasRoute({ method: "POST", url: "/v1/calls" })).toBe(false);
    } finally {
      Server.prototype.listen = original;
    }
  }, 40_000);
});
