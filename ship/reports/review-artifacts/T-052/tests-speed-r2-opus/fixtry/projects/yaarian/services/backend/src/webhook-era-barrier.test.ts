import { createHash } from "node:crypto";
import { connect, createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import { AccessToken } from "livekit-server-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import * as era from "./consent/era.js";
import { createWorld, joinedEvent } from "./join-fixtures.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// F-T-019-2381 (PR #143 restack, Astra; D-197): the webhook listener must not accept a join before main's consent era
// barrier has run. A join decided on the restored, pre-reset consents would be admitted (TB2, D-180). The migration and
// the barrier run exactly once, before the listener binds, on every path.

vi.mock("./consent/era.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./consent/era.js")>();
  return { ...real, enforceEraBarrier: vi.fn(real.enforceEraBarrier) };
});

vi.mock("./rooms/webhook.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./rooms/webhook.js")>();
  return { ...real, buildWebhookApp: vi.fn(real.buildWebhookApp) };
});

const barrier = vi.mocked(era.enforceEraBarrier);
const webhookBuilt = vi.mocked(buildWebhookApp);
const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => { barrier.mockClear(); webhookBuilt.mockClear(); while (cleanups.length) await cleanups.pop()!(); });

const secret = "x".repeat(32);
const API_KEY = "example"; // pragma: allowlist secret (synthetic test fixture)

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as { port: number };
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

const refused = (port: number) => new Promise<boolean>((resolve) => {
  const socket = connect(port, "127.0.0.1");
  socket.once("connect", () => { socket.destroy(); resolve(false); });
  socket.once("error", () => resolve(true));
});

async function postSigned(port: number, payload: object): Promise<number> {
  const body = Buffer.from(JSON.stringify(payload));
  const jwt = new AccessToken(API_KEY, secret, { ttl: 60 });
  jwt.sha256 = createHash("sha256").update(body).digest("base64");
  const response = await fetch(`http://127.0.0.1:${port}/internal/livekit`, { method: "POST", body,
    headers: { "content-type": "application/webhook+json", authorization: await jwt.toJwt() } });
  return response.status;
}

// Staging-like deployment config: an era-1 database served by configured era 2 (a restore), webhook on.
async function restoredDeployment(variant: "staging" | "webhook-off" = "staging") {
  const db = await isolatedDatabase();
  cleanups.push(() => db.close());
  const port = await freePort();
  const shared = { DATABASE_URL: db.config.DATABASE_URL, REDIS_URL: db.config.REDIS_URL, CONSENT_ERA: "2" };
  const config = variant === "staging"
    ? readConfig({ DEPLOY_ENV: "staging", LIVEKIT_URL: "wss://voice.example.com", LIVEKIT_API_KEY: API_KEY, LIVEKIT_API_SECRET: secret,
      DISCOVERY_CURSOR_SECRET: secret, LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive",
      LIVEKIT_WEBHOOK_PORT: String(port), ...shared })
    : readConfig({ DEPLOY_ENV: "test", ...shared });
  const removed: string[] = [];
  const world = await createWorld(db.pool);
  const event = joinedEvent(world, "PA_restored");
  const present = () => removed.length === 0;
  const media = {
    probe: async () => ({ nonce: world.nonce, sid: world.sid }),
    open: async () => world.sid,
    occupied: async () => present(),
    close: async () => undefined,
    rooms: async () => [{ name: world.id, sid: world.sid, metadata: world.nonce }],
    participants: async () => (present() ? [event.participant] : []),
    remove: async (_room: string, identity: string) => { removed.push(identity); },
  };
  return { db, port, config, media, removed, event };
}

describe.skipIf(skipDbTests)("webhook startup and the consent era barrier (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  it("binds no listener while the barrier waits, and checks the join against the reset consents after it", async () => {
    const { db, port, config, media, removed, event } = await restoredDeployment();
    const holder = await db.pool.connect();
    cleanups.push(async () => { await holder.query("ROLLBACK").catch(() => undefined); holder.release(); });
    await holder.query("BEGIN");
    await holder.query("SELECT era FROM consent_era FOR SHARE"); // an in-flight consent write: the barrier waits for it
    const app = buildApp({ config, pool: db.pool, media: media as never, maintenance: true, redisPrefix: db.redisPrefix });
    cleanups.push(() => app.close());
    const ready = app.ready().then(() => null, (error: unknown) => error);
    await delay(1_000); // the barrier is pending behind the held lock
    expect(await refused(port)).toBe(true);
    expect(app.webhookAddress()).toBeUndefined();
    expect((await db.pool.query<{ era: number }>("SELECT era::int FROM consent_era")).rows[0]!.era).toBe(1);
    await holder.query("COMMIT");
    expect(await ready).toBeNull();
    expect((await db.pool.query<{ era: number; consents: number }>(
      "SELECT era::int, (SELECT count(*)::int FROM consents) AS consents FROM consent_era")).rows[0]).toEqual({ era: 2, consents: 0 });
    expect(await postSigned(app.webhookAddress()!.port, event)).toBe(204);
    expect(removed).toEqual([event.participant.identity]); // denied: the restored consent is gone
  }, 30_000);

  it("runs the barrier exactly once with the webhook enabled", async () => {
    const { db, config, media } = await restoredDeployment();
    const app = buildApp({ config, pool: db.pool, media: media as never, maintenance: true, redisPrefix: db.redisPrefix });
    cleanups.push(() => app.close());
    await app.ready();
    expect(barrier).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("runs the barrier exactly once with the webhook disabled", async () => {
    const { db, config, media } = await restoredDeployment("webhook-off");
    expect(config.LIVEKIT_WEBHOOK_ENABLED).toBe(false);
    const app = buildApp({ config, pool: db.pool, media: media as never, maintenance: true, redisPrefix: db.redisPrefix });
    cleanups.push(() => app.close());
    await app.ready();
    expect(barrier).toHaveBeenCalledTimes(1);
    expect((await db.pool.query<{ era: number }>("SELECT era::int FROM consent_era")).rows[0]!.era).toBe(2);
  }, 30_000);

  it("does not run the barrier when maintenance is off", async () => {
    const { db, config, media } = await restoredDeployment();
    const app = buildApp({ config, pool: db.pool, media: media as never, redisPrefix: db.redisPrefix });
    cleanups.push(() => app.close());
    await app.ready();
    expect(barrier).not.toHaveBeenCalled();
  }, 30_000);

  // F-T-019-2522: avvio queues a close() until boot ends, so only a close() after the 10 s plugin timeout reaches the
  // startup while it is still inside the barrier. The barrier is held in memory until then (no database lock).
  it("never binds, and leaves no listener, when close() follows the plugin timeout while the barrier is pending", async () => {
    const { db, port, config, media } = await restoredDeployment();
    const real = await vi.importActual<typeof import("./consent/era.js")>("./consent/era.js");
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    barrier.mockImplementationOnce(async (...args: Parameters<typeof real.enforceEraBarrier>) => {
      await held;
      return real.enforceEraBarrier(...args);
    });
    const app = buildApp({ config, pool: db.pool, media: media as never, maintenance: true, redisPrefix: db.redisPrefix });
    const readyResult = await app.ready().then(() => "ready", (error: unknown) => (error as { code?: string }).code ?? String(error));
    expect(readyResult).toMatch(/TIMEOUT/);
    const closing = app.close();
    await delay(200);
    release();
    await closing;
    await delay(200);
    expect(webhookBuilt).not.toHaveBeenCalled();
    expect(await refused(port)).toBe(true);
    expect(app.webhookAddress()).toBeUndefined();
  }, 40_000);
});
