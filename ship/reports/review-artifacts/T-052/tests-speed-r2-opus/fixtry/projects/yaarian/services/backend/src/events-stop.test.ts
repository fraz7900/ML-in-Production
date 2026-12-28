// F-T-051-326: a stop holds no database connection back, whatever a sign-in to /v1/events was doing when it began.
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { RegisterResponse } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import { Revocations } from "./auth/revocations.js";
import { RateLimiter } from "./limits.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// A promise and the hand that resolves it.
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("the subscriptions while they close", () => {
  // A pool that hands out its one client when the test says so.
  function slowPool() {
    const client = { query: vi.fn(async () => ({})), release: vi.fn(), on: vi.fn() };
    const granted = deferred<PoolClient>();
    const connect = vi.fn(() => granted.promise);
    return { client, connect, pool: { connect } as unknown as Pool, grant: () => granted.resolve(client as unknown as PoolClient) };
  }

  it("takes no connection once the closing has begun, and refuses", async () => {
    const { pool, connect } = slowPool();
    const revocations = new Revocations(pool);
    await revocations.close();
    await expect(revocations.listen()).rejects.toMatchObject({ status: 503 });
    expect(connect).not.toHaveBeenCalled();
  });

  it("gives back a connection that was just being made, and refuses whoever waited for it", async () => {
    const { pool, client, grant } = slowPool();
    const revocations = new Revocations(pool);
    const waiting = revocations.listen().then(() => "listening", (error: { status?: number }) => error.status);
    const closed = revocations.close();
    grant();
    await closed;
    expect(await waiting).toBe(503);
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(client.query).not.toHaveBeenCalled();
  });
});

describe.skipIf(skipDbTests)("a sign-in to /v1/events that is on its way when the server stops", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); });
  afterAll(async () => { vi.restoreAllMocks(); await db.close(); });

  it("leaves no connection leased", async () => {
    const app = buildApp(db);
    const entered = deferred();
    const resume = deferred();
    const check = RateLimiter.prototype.check;
    vi.spyOn(RateLimiter.prototype, "check").mockImplementation(async function (this: RateLimiter, ...args) {
      await check.apply(this, args);
      if (args[0] === "events") { entered.resolve(); await resume.promise; }
    });
    const close = Revocations.prototype.close;
    vi.spyOn(Revocations.prototype, "close").mockImplementation(async function (this: Revocations) {
      await close.call(this);
      resume.resolve();
    });
    const port = await startServer(app, 0);
    const made = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: "stop_events", clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    const { sessionToken } = RegisterResponse.parse(made.json());
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", sessionToken]);
    socket.onerror = () => undefined;
    let opened = false;
    socket.onopen = () => { opened = true; socket.close(); };
    await entered.promise;
    await app.close();
    await delay(200);
    expect([db.pool.totalCount - db.pool.idleCount, opened]).toEqual([0, false]);
  }, 20_000);
});
