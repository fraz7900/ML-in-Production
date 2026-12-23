// T-041 S4d config, Opus review round 3: the orders of start and close, with the real app and the shared local Postgres.
import { randomUUID } from "node:crypto";

import { Redis } from "../../projects/yaarian/node_modules/ioredis/built/index.js";
import type { Pool, PoolClient } from "../../projects/yaarian/node_modules/@types/pg/index.js";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { EVENT_PROTOCOL } from "../../projects/yaarian/services/backend/src/delivery.js";
import { createWorld } from "../../projects/yaarian/services/backend/src/join-fixtures.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
const gate = () => {
  let open = () => {};
  const passed = new Promise<void>((resolve) => { open = resolve; });
  return { open: () => open(), passed };
};

describe("start and close", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); }, 15_000);
  afterEach(() => { vi.restoreAllMocks(); });

  // `answer`: what a question about people waits for. `preAuth`: another pool for sign-ins and the revocation listener.
  const build = async ({ answer = async () => undefined, preAuth }: { answer?: () => Promise<unknown>; preAuth?: Pool } = {}) => {
    await db.pool.query("TRUNCATE calls CASCADE");
    const w = await createWorld(db.pool);
    const asked: number[] = [];
    const media = { ...idleMedia,
      rooms: async (names: string[]) => { if (names.length) asked.push(performance.now()); return []; },
      participants: async () => { asked.push(performance.now()); await answer(); return []; } };
    const shared = db.pool as unknown as Pool;
    const pools = { foreground: shared, maintenance: shared, delivery: shared, preAuth: preAuth ?? shared };
    const app = buildApp({ config: { ...db.config, CALL_OCCUPANCY_ENABLED: true }, pools: pools as never,
      redisPrefix: db.redisPrefix, media, maintenance: true });
    return { w, app, asked };
  };

  // The preAuth pool whose LISTEN gets no answer for a while (a database connection that went silent).
  const silentListener = () => {
    const [reached, back] = [gate(), gate()];
    const wrap = (client: PoolClient) => new Proxy(client, { get(target, key) {
      const value = Reflect.get(target, key, target) as unknown;
      if (key === "query") {
        return async (...args: unknown[]) => {
          if (typeof args[0] === "string" && args[0].startsWith("LISTEN")) { reached.open(); await back.passed; }
          return (value as (...given: unknown[]) => Promise<unknown>).apply(target, args);
        };
      }
      return typeof value === "function" ? (value as () => unknown).bind(target) : value;
    } });
    const pool = new Proxy(db.pool as unknown as Pool, { get(target, key) {
      const value = Reflect.get(target, key, target) as unknown;
      if (key === "connect") return async () => wrap(await target.connect());
      return typeof value === "function" ? (value as () => unknown).bind(target) : value;
    } });
    return { pool, reached, back };
  };

  const socketConnecting = async (silentFor: number) => {
    const silent = silentListener();
    const { app, asked } = await build({ preAuth: silent.pool });
    await app.ready();
    const made = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: `op${randomUUID().slice(0, 8).replace(/\d/g, "x").replace(/-/g, "x")}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    expect(made.statusCode).toBe(201);
    const token = made.json<{ sessionToken: string }>().sessionToken;
    const socket = app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `${EVENT_PROTOCOL}, ${token}` } }).catch(() => undefined);
    await silent.reached.passed;
    const from = performance.now();
    let closedAt = Infinity;
    let how = "resolved";
    const closing = app.close().catch((error: { code?: string }) => { how = `REJECTED (${error.code})`; })
      .then(() => { closedAt = performance.now(); });
    const release = setTimeout(silent.back.open, silentFor);
    await Promise.race([closing, pause(silentFor + 8_000)]);
    clearTimeout(release);
    await pause(7_000);
    const after = asked.map((at) => Math.round(at - from)).filter((at) => at > 50);
    console.log(`LISTEN silent for ${silentFor} ms: close() ${how} after ${Math.round(closedAt - from)} ms; questions after close() was called, ms: ${after.join(" ") || "none"}`);
    void socket;
    return { after, closed: Math.round(closedAt - from) };
  };

  it("control: a WebSocket that connects at once", async () => {
    expect((await socketConnecting(0)).after).toEqual([]);
  }, 40_000);

  it("a WebSocket whose LISTEN takes 5 s: no question after close() was called", async () => {
    expect((await socketConnecting(5_000)).after).toEqual([]);
  }, 40_000);

  it("a WebSocket whose LISTEN takes 11 s (Fastify gives a hook 10 s): no question after close() has resolved", async () => {
    const { after, closed } = await socketConnecting(11_000);
    expect(after.filter((at) => at > closed)).toEqual([]);
  }, 50_000);

  it("a pass under way is awaited, and closing twice at once works", async () => {
    const answered = gate();
    const { app, asked } = await build({ answer: () => answered.passed });
    await app.ready();
    await vi.waitFor(() => expect(asked).toHaveLength(2), { timeout: 5_000 });
    let closed = 0;
    const both = [app.close().then(() => { closed += 1; }), app.close().then(() => { closed += 1; })];
    await pause(700);
    expect(closed).toBe(0);
    answered.open();
    await Promise.all(both);
    await pause(3_500);
    expect({ closed, asked: asked.length }).toEqual({ closed: 2, asked: 2 });
    await app.close();
  }, 20_000);

  it("close() called before ready(), at the same time as ready(), and right after it", async () => {
    const never = await build();
    await never.app.close();
    const together = await build();
    await Promise.allSettled([together.app.ready(), together.app.close()]);
    const after = await build();
    await after.app.ready();
    await after.app.close();
    const counts = [never, together, after].map(({ asked }) => asked.length);
    await pause(3_500);
    expect([never, together, after].map(({ asked }) => asked.length)).toEqual(counts);
  }, 20_000);

  it("a start that fails (no Redis): ready() rejects, close() works, the loop never asks", async () => {
    vi.spyOn(Redis.prototype, "ping").mockRejectedValueOnce(new Error("no cache"));
    const { app, asked } = await build();
    await expect(app.ready()).rejects.toThrow("no cache");
    await app.close();
    await pause(3_200);
    expect(asked).toEqual([]);
  }, 20_000);

  it("OBSERVED (item 8): an onReady hook that goes on after the close leaves the maintenance timer running", async () => {
    const [pinged, pong] = [gate(), gate()];
    vi.spyOn(Redis.prototype, "ping").mockImplementationOnce(async () => { pinged.open(); await pong.passed; return "PONG"; });
    const { app, asked } = await build();
    const ready = app.ready().then(() => "ready", () => "given up");
    await pinged.passed;
    expect(await ready).toBe("given up"); // Fastify's own 10 s
    await app.close();
    const query = vi.spyOn(db.pool, "query");
    pong.open();
    await pause(3_500);
    console.log(`after close(): ${query.mock.calls.length} maintenance queries in 3.5 s; occupancy questions ${asked.length}`);
    expect(asked).toEqual([]);
  }, 30_000);
});
