// T-056, the condition of D-610: a sign-in whose phone has left while it waited for a connection gives it back unused.
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { connect, type Socket } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { EVENT_PROTOCOL } from "../delivery.js";
import { idleMedia } from "../pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { digest } from "./replace.js";
import { viewer } from "./routes.js";
import { lookupSession } from "./session-lookup.js";

function gate() {
  let open!: () => void;
  return { opened: new Promise<void>((resolve) => { open = resolve; }), open: () => open() };
}
const ran = ["BEGIN", "SELECT", "ROLLBACK"];

describe.skipIf(skipDbTests)("a sign-in whose phone has left", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const token = `yr1_${randomBytes(32).toString("base64url")}`;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    const id = newOpaqueId("acct");
    await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
      VALUES ($1, $1, '2026-12-16', true)`, [id]);
    await suite.pool.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [digest(token), id]);
  }, 40_000);
  afterAll(async () => { await suite?.close(); });

  // A server whose sign-in pool has one connection, held by the test until it hands it over. Its statements are noted.
  async function server(afterBegin?: () => Promise<void>) {
    const preAuth = createAppPool(suite.config.DATABASE_URL, 1);
    preAuth.options.connectionTimeoutMillis = 30_000; // nothing here may run out of time
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, media: idleMedia,
      pools: { foreground: suite.pool, maintenance: suite.pool, delivery: suite.pool, preAuth } });
    app.get("/test/me", async (request) => ({ id: await viewer(suite.pool, request) }));
    await app.listen({ host: "127.0.0.1", port: 0 });
    app.server.setMaxListeners(0); // one for each phone below
    const held: PoolClient = await preAuth.connect();
    const pid = (await held.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
    const statements: string[] = [], released: unknown[] = [], back = gate();
    const query = held.query.bind(held) as (...args: unknown[]) => Promise<unknown>;
    held.query = (async (...args: unknown[]) => {
      const word = String(args[0]).trim().split(/\W/)[0]!;
      statements.push(word);
      const result = await query(...args);
      if (word === "BEGIN") await afterBegin?.();
      return result;
    }) as never;
    preAuth.on("release", (error) => { if (released.push(error) === 2) back.open(); });
    const waiting = (count: number) => new Promise<void>((resolve) => {
      const real = preAuth.connect.bind(preAuth) as (...args: unknown[]) => unknown;
      preAuth.connect = ((...args: unknown[]) => {
        const pending = real(...args); // the pool's own `query` hands in a callback
        if (preAuth.waitingCount === count) resolve();
        return pending;
      }) as never;
    });
    // A bare socket: `leave` ends when the server has seen it close.
    const phone = (head: string[], event: "request" | "upgrade" = "request") => {
      const seen = gate();
      const socket = connect((app.server.address() as { port: number }).port, "127.0.0.1");
      app.server.prependListener(event, (request: IncomingMessage, other: ServerResponse | Socket) => {
        if (request.socket.remotePort === socket.localPort) other.once("close", seen.open);
      });
      socket.on("error", () => undefined);
      socket.write([...head, "host: 127.0.0.1", "", ""].join("\r\n"));
      // An upgrade's phone leaves by a reset: Node reads an orderly end there but closes nothing, so nothing hears it
      // (@fastify/websocket's onUpgrade listens for 'error' only).
      return { leave: () => { if (event === "upgrade") socket.resetAndDestroy(); else socket.destroy(); return seen.opened; } };
    };
    const ask = () => phone(["GET /test/me HTTP/1.1", `authorization: Bearer ${token}`]);
    const same = async () => (await preAuth.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid === pid;
    const close = async () => {
      app.server.closeAllConnections();
      await app.close();
      await preAuth.end();
    };
    return { app, preAuth, held, statements, released, back: back.opened, waiting, phone, ask, same, close };
  }

  it("A: sends nothing on the connection that comes free, and hands it back as it was", async () => {
    const s = await server();
    const queued = s.waiting(1), phone = s.ask();
    await queued;
    await phone.leave();
    s.held.release();
    await s.back;
    expect(s.statements).toEqual([]);
    expect(s.released).toEqual([undefined, undefined]);
    expect(await s.same()).toBe(true);
    await s.close();
  });

  it("B: a person behind many phones that left is answered, and only that sign-in is read", async () => {
    const s = await server();
    const queued = s.waiting(50), gone = [];
    for (let i = 0; i < 50; i++) gone.push(s.ask());
    await queued;
    await Promise.all(gone.map((phone) => phone.leave()));
    const last = s.waiting(51);
    const answer = s.app.inject({ url: "/test/me", headers: { authorization: `Bearer ${token}` } }).then((r) => r);
    await last;
    s.held.release();
    expect((await answer).statusCode).toBe(200);
    expect(s.statements.filter((word) => word === "SELECT")).toHaveLength(1);
    await s.close();
  });

  it("C: lets a lookup that has begun run to its end", async () => {
    const begun = gate(), go = gate();
    const s = await server(async () => { begun.open(); await go.opened; });
    s.held.release();
    const phone = s.ask();
    await begun.opened;
    await phone.leave();
    go.open();
    await s.back;
    expect(s.statements).toEqual(ran);
    expect(s.released).toEqual([undefined, undefined]);
    expect(await s.same()).toBe(true);
    await s.close();
  });

  it("D: reads as before for a caller with no signal", async () => {
    const s = await server();
    s.held.release();
    expect(await lookupSession(s.preAuth, digest(token))).toMatchObject({ tokenHash: digest(token), status: "active" });
    expect(s.statements).toEqual(ran);
    await s.close();
  });

  it("E: the upgrade of the events socket lets go of it in the same way", async () => {
    const s = await server();
    const queued = s.waiting(1);
    const phone = s.phone(["GET /v1/events HTTP/1.1", "connection: upgrade", "upgrade: websocket", "sec-websocket-version: 13",
      `sec-websocket-key: ${randomBytes(16).toString("base64")}`,
      `sec-websocket-protocol: ${EVENT_PROTOCOL}, ${token}`], "upgrade");
    await queued;
    await phone.leave();
    s.held.release();
    await s.back;
    expect(s.statements).toEqual([]);
    expect(s.released).toEqual([undefined, undefined]);
    await s.close();
  });
});
