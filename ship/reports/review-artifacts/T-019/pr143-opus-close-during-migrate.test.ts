// PR #143 Opus round-1 probe (F-T-019-2321): app.close() while the D-188 webhook plugin is still awaiting a slow
// migration. Expected: after close() resolves, no webhook listener is bound. The maintenance pool's connect() is gated
// in memory (no database lock is held, so no other suite is affected).
import { connect } from "node:net";

import { afterAll, expect, it } from "vitest";

import { buildApp } from "../../src/app.js";
import { readConfig } from "../../src/config.js";
import type { Media } from "../../src/rooms/media.js";
import { isolatedDatabase } from "../../src/test-db.js";

const cleanups: Array<() => Promise<unknown>> = [];
afterAll(async () => { while (cleanups.length) await cleanups.pop()!(); });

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

it("no webhook listener survives app.close() issued while the plugin awaits a slow migration", async () => {
  const db = await isolatedDatabase();
  cleanups.push(() => db.close());
  const media = { rooms: async () => [], participants: async () => [], removeParticipant: async () => undefined,
    deleteRoom: async () => undefined, createRoom: async () => undefined } as unknown as Media;
  // A fixed port so that the probe can see a listener that the app no longer reports.
  const port = 39000 + Math.floor(Math.random() * 1000);
  const config = readConfig({ DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL, REDIS_URL: db.config.REDIS_URL,
    LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_WEBHOOK_PORT: String(port) });
  const gate = gatedPool(db.pool);
  const pools = { foreground: db.pool, maintenance: gate.proxy, delivery: db.pool, preAuth: db.pool };
  const app = buildApp({ config, pools, media, redisPrefix: db.redisPrefix, maintenance: true });
  const ready = app.ready().then(() => "ready", (error: unknown) => `rejected: ${String(error)}`);
  await gate.entered; // the plugin is inside migrate(maintenancePool)
  const closing = app.close().then(() => "closed", (error: unknown) => `close rejected: ${String(error)}`);
  await new Promise((resolve) => setTimeout(resolve, 200));
  gate.release(); // the slow migration now completes
  const closeResult = await closing;
  const readyResult = await ready;
  await new Promise((resolve) => setTimeout(resolve, 200));
  const open = await portOpen(port);
  // Record what happened, then assert the safe outcome.
  console.info(JSON.stringify({ closeResult, readyResult, webhookOpenAfterClose: open, reported: app.webhookAddress() ?? null }));
  if (open) cleanups.push(async () => { await (app as unknown as { close(): Promise<void> }).close(); });
  expect(open).toBe(false);
});

it("no webhook listener binds after ready() timed out on a migration slower than pluginTimeout and close() resolved", async () => {
  const db = await isolatedDatabase();
  cleanups.push(() => db.close());
  const media = { rooms: async () => [], participants: async () => [], removeParticipant: async () => undefined,
    deleteRoom: async () => undefined, createRoom: async () => undefined } as unknown as Media;
  const port = 40000 + Math.floor(Math.random() * 1000);
  const config = readConfig({ DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL, REDIS_URL: db.config.REDIS_URL,
    LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_WEBHOOK_PORT: String(port) });
  const gate = gatedPool(db.pool);
  const pools = { foreground: db.pool, maintenance: gate.proxy, delivery: db.pool, preAuth: db.pool };
  const app = buildApp({ config, pools, media, redisPrefix: db.redisPrefix, maintenance: true });
  const readyResult = await app.ready().then(() => "ready", (error: unknown) => `rejected: ${(error as { code?: string }).code}`);
  const closeResult = await app.close().then(() => "closed", (error: unknown) => `close rejected: ${String(error)}`);
  gate.release(); // the slow migration completes only now
  await new Promise((resolve) => setTimeout(resolve, 500));
  const open = await portOpen(port);
  console.info(JSON.stringify({ readyResult, closeResult, webhookOpenAfterClose: open, reported: app.webhookAddress() ?? null }));
  if (open) cleanups.push(async () => { const address = app.webhookAddress(); void address; });
  expect(open).toBe(false);
}, 30_000);
