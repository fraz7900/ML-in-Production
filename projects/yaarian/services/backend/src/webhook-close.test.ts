import { createServer, connect } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import { afterEach, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// F-T-019-2301 / F-T-019-2321 (PR #143 round 1, Astra and Opus reproductions): app.close() while the webhook plugin
// still awaits a slow migration must leave no webhook listener behind, also when ready() already timed out.

const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });

// The maintenance pool's first connect() is held in memory (no database lock), so no other suite is affected.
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

async function slowMigrationApp() {
  const db = await isolatedDatabase();
  cleanups.push(() => db.close());
  const port = await freePort();
  const config = readConfig({ DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL, REDIS_URL: db.config.REDIS_URL,
    LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_WEBHOOK_PORT: String(port) });
  const gate = gatedPool(db.pool);
  const pools = { foreground: db.pool, maintenance: gate.proxy, delivery: db.pool, preAuth: db.pool };
  const app = buildApp({ config, pools, media, redisPrefix: db.redisPrefix, maintenance: true });
  return { app, gate, port };
}

describe.skipIf(skipDbTests)("close while the webhook plugin awaits a slow migration (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  it("leaves no webhook listener when app.close() is issued during the migration", async () => {
    const { app, gate, port } = await slowMigrationApp();
    const ready = app.ready().then(() => "ready", () => "rejected");
    await gate.entered;
    const closing = app.close();
    await delay(200);
    gate.release();
    await closing;
    await ready;
    await delay(200);
    expect(await portOpen(port)).toBe(false);
    expect(app.webhookAddress()).toBeUndefined();
  }, 30_000);

  it("leaves no webhook listener when ready() timed out on the migration and close() was issued afterwards", async () => {
    const { app, gate, port } = await slowMigrationApp();
    await expect(app.ready()).rejects.toMatchObject({ code: "FST_ERR_PLUGIN_TIMEOUT" });
    const closing = app.close();
    await delay(200);
    gate.release(); // the migration completes only now; close must wait for the plugin, then no bind may follow
    await closing;
    await delay(300);
    expect(await portOpen(port)).toBe(false);
    expect(app.webhookAddress()).toBeUndefined();
  }, 40_000);
});
