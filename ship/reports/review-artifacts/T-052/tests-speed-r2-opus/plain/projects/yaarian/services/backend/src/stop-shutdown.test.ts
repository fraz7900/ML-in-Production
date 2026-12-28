// T-051 J3e (F-T-051-480, 463, 481): shutdown with the server's OWN pools (no pool/pools handed in).
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { connect, type Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import { RegisterResponse } from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { Revocations } from "./auth/revocations.js";
import { ENDED_CHANNEL } from "./staff/tell.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const upgradeRequest = (path: string) => [
  `GET ${path} HTTP/1.1`,
  "Host: x",
  "Connection: Upgrade",
  "Upgrade: websocket",
  "Sec-WebSocket-Version: 13",
  `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`,
  "",
  "",
].join("\r\n");

describe.skipIf(skipDbTests)("T-051 J3e shutdown with own pools (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const clients: Socket[] = [];
  const unhandled: string[] = [];
  const onUnhandled = (error: unknown) => { unhandled.push(String(error)); };

  beforeAll(async () => {
    suite = await isolatedDatabase();
    process.on("unhandledRejection", onUnhandled);
  }, 60_000);
  afterEach(() => {
    for (const client of clients.splice(0)) client.destroy();
    unhandled.length = 0;
  });
  afterAll(async () => {
    process.off("unhandledRejection", onUnhandled);
    await suite?.close();
  }, 15_000);

  async function makeToken(app: FastifyInstance, handle: string): Promise<string> {
    const made = await app.inject({
      method: "POST",
      url: "/v1/accounts",
      payload: {
        installId: randomUUID(),
        handle,
        clientVersion: "2.0.0",
        acceptedTermsVersion: "2026-12-16",
        declaredAdult: true,
      },
    });
    expect(made.statusCode).toBe(201);
    return RegisterResponse.parse(made.json()).sessionToken;
  }

  it("480: stops in under 2 s after a healthy events socket using its own pools", async () => {
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, maintenance: true });
    const captured: Revocations[] = [];
    const origListen = Revocations.prototype.listen;
    Revocations.prototype.listen = async function (this: Revocations) {
      captured.push(this);
      return origListen.call(this);
    };
    try {
      const port = await startServer(app, 0);
      const token = await makeToken(app, "j3e_healthy");
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", token]);
      await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = () => reject(new Error("ws failed to open"));
      });
      const start = performance.now();
      const outcome = await Promise.race([
        app.close().then(() => "stopped" as const, (err: unknown) => `error:${String(err)}`),
        pause(2_000).then(() => "timeout" as const),
      ]);
      const elapsed = performance.now() - start;
      // Release if timed out so the pool doesn't hang vitest teardown.
      if (outcome !== "stopped") await captured[0]?.close();
      expect(outcome).toBe("stopped");
      expect(elapsed).toBeLessThan(2_000);
      expect(unhandled).toEqual([]);
    } finally {
      Revocations.prototype.listen = origListen;
    }
  });

  it("463: stops cleanly within 60 s when both LISTEN replies are slow (5.5 s each, > 10 s pluginTimeout)", async () => {
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, maintenance: true });
    const origListen = Revocations.prototype.listen;
    let markReady!: () => void;
    const ready = new Promise<void>((resolve) => { markReady = resolve; });
    const captured: Revocations[] = [];
    const seen: string[] = [];
    let listens = 0;
    Revocations.prototype.listen = async function (this: Revocations) {
      captured.push(this);
      const pool = (this as unknown as { pool: { connect: () => Promise<{ query: (...args: unknown[]) => Promise<unknown> }> } }).pool;
      const connectOrig = pool.connect.bind(pool);
      pool.connect = async () => {
        const client = await connectOrig();
        const queryOrig = client.query.bind(client);
        client.query = async (...args: unknown[]) => {
          const sql = String(args[0]);
          const result = await queryOrig(...args);
          if (sql.startsWith("LISTEN")) {
            seen.push(sql);
            listens += 1;
            markReady();
            await pause(5_500);
          }
          return result;
        };
        return client;
      };
      return origListen.call(this);
    };
    try {
      const port = await startServer(app, 0);
      const token = await makeToken(app, "j3e_slow");
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", token]);
      ws.onerror = () => undefined;
      await Promise.race([ready, delay(30_000, undefined, { ref: false }).then(() => { throw new Error("LISTEN never started"); })]);
      const start = performance.now();
      const outcome = await Promise.race([
        app.close().then(() => "stopped" as const, (err: unknown) => `error:${String(err)}`),
        pause(20_000).then(() => "timeout" as const),
      ]);
      const elapsed = performance.now() - start;
      if (outcome !== "stopped") await captured[0]?.close();
      expect(listens).toBe(2);
      expect(seen).toEqual(["LISTEN yaarian_session_revocation", `LISTEN ${ENDED_CHANNEL}`]);
      expect(outcome).toBe("stopped");
      expect(elapsed).toBeLessThan(20_000);
      expect(unhandled).toEqual([]);
    } finally {
      Revocations.prototype.listen = origListen;
      await app.close().catch(() => undefined);
    }
  }, 60_000);

  it("481/451/500: holds an unread long upgrade response open until cut at requestTimeout", async () => {
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, maintenance: true, upgradeLimitMs: 15_000 });
    let response: ServerResponse | undefined;
    app.addHook("onRequest", async (_request, reply) => { response = reply.raw; });
    app.get("/v1/j3e-unread", async () => "x".repeat(4 * 1024 * 1024));
    app.server.requestTimeout = 2_000;
    const held = () => new Promise<number>((resolve) => app.server.getConnections((_err, count) => resolve(count)));
    try {
      const port = await startServer(app, 0);
      const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true }, () => {
        socket.write(upgradeRequest("/v1/j3e-unread"));
      });
      socket.on("error", () => undefined);
      socket.pause();
      clients.push(socket);
      await pause(300);
      expect(await held()).toBe(1);
      const start = performance.now();
      const closing = app.close().then(() => "stopped" as const, (err: unknown) => `error:${String(err)}`);
      await pause(1_500);
      expect(await held()).toBe(1);
      expect(response?.headersSent).toBe(true);
      expect(response?.writableFinished).toBe(false);
      const outcome = await Promise.race([closing, pause(4_000).then(() => "timeout" as const)]);
      const elapsed = performance.now() - start;
      expect(outcome).toBe("stopped");
      expect(elapsed).toBeGreaterThanOrEqual(1_800);
      expect(elapsed).toBeLessThan(4_000);
      expect(unhandled).toEqual([]);
    } finally {
      await app.close().catch(() => undefined);
    }
  });

  it("J3e-3: after preClose starts (while close waits on an open request), Revocations.listen() throws 503 and takes no pool connection", async () => {
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, maintenance: true });
    let releaseRequest!: () => void;
    const held = new Promise<void>((resolve) => { releaseRequest = resolve; });
    let requestArrived!: () => void;
    const arrived = new Promise<void>((resolve) => { requestArrived = resolve; });
    app.get("/v1/j3e-hold", async () => {
      requestArrived();
      await held;
      return { ok: true };
    });
    const captured: Revocations[] = [];
    const origListen = Revocations.prototype.listen;
    Revocations.prototype.listen = async function (this: Revocations) {
      captured.push(this);
      return origListen.call(this);
    };
    try {
      const port = await startServer(app, 0);
      const token = await makeToken(app, "j3e_preclose");
      // Open a healthy socket once to capture the Revocations instance, then close it so no client is held.
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", token]);
      await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = () => reject(new Error("ws failed to open"));
      });
      // Hold one HTTP request open so app.close() runs preClose and waits before onClose.
      const pending = fetch(`http://127.0.0.1:${port}/v1/j3e-hold`);
      await arrived;
      const closing = app.close();
      await pause(500);
      // Spy on the sign-in pool's connect(): must not be called once preClose began.
      const rev = captured[0]!;
      const pool = (rev as unknown as { pool: { connect: () => Promise<unknown> } }).pool;
      const connectOrig = pool.connect.bind(pool);
      let connects = 0;
      pool.connect = () => { connects += 1; return connectOrig(); };
      let error: unknown;
      const closedBefore = (rev as unknown as { closed: boolean }).closed;
      try {
        await rev.listen();
      } catch (err) {
        error = err;
      }
      releaseRequest();
      await pending;
      await closing;
      expect({ closedBefore, connects, status: (error as { status?: number } | undefined)?.status }).toEqual({
        closedBefore: true,
        connects: 0,
        status: 503,
      });
      expect(unhandled).toEqual([]);
    } finally {
      Revocations.prototype.listen = origListen;
    }
  });
});
