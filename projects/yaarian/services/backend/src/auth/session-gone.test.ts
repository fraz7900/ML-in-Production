// T-056, the condition of D-610: a sign-in whose phone has left while it waited for a connection gives it back unused.
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { connect, type Socket } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { EVENT_PROTOCOL } from "../delivery.js";
import type { HttpError } from "../http.js";
import { idleMedia } from "../pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { digest } from "./replace.js";
import { viewer } from "./routes.js";
import { lookupSession } from "./session-lookup.js";
import { SignInLine } from "./sign-in-line.js";

function gate() {
  let open!: () => void;
  return { opened: new Promise<void>((resolve) => { open = resolve; }), open: () => open() };
}
const ran = ["BEGIN", "SELECT", "ROLLBACK"];
const newToken = () => `yr1_${randomBytes(32).toString("base64url")}`;

describe.skipIf(skipDbTests)("a sign-in whose phone has left", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const token = newToken();
  let person: string;
  // Registered where a thing is made and run backwards, so a test that fails leaves no server, pool or held connection.
  const cleanups: Array<() => unknown> = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    person = newOpaqueId("acct");
    await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
      VALUES ($1, $1, '2026-12-16', true)`, [person]);
    await suite.pool.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [digest(token), person]);
  }, 40_000);
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });
  afterAll(async () => { await suite?.close(); });

  // A server whose sign-in pool has one connection, held by the test until it hands it over. Its statements are noted.
  async function server(afterBegin?: () => Promise<void>) {
    const preAuth = createAppPool(suite.config.DATABASE_URL, 1);
    preAuth.options.connectionTimeoutMillis = 30_000; // nothing here may run out of time
    cleanups.push(() => preAuth.end());
    const app = buildApp({ config: { ...suite.config, CONSENT_V3_ENABLED: true }, redisPrefix: suite.redisPrefix,
      media: idleMedia, pools: { foreground: suite.pool, maintenance: suite.pool, delivery: suite.pool, preAuth } });
    cleanups.push(async () => { app.server.closeAllConnections(); await app.close(); });
    const errors: number[] = [];
    app.addHook("onError", async (_request, _reply, error) => { errors.push((error as unknown as HttpError).status); });
    app.get("/test/me", async (request) => ({ id: await viewer(suite.pool, request) }));
    const later: Array<Promise<unknown>> = [];
    app.get("/test/later", async (request) => { // a sign-in begun once the handler has ended
      later.push(new Promise((resolve) => setTimeout(() => resolve(viewer(suite.pool, request)), 50)));
      return {};
    });
    await app.listen({ host: "127.0.0.1", port: 0 });
    app.server.setMaxListeners(0); // one for each phone below
    const held: PoolClient = await preAuth.connect();
    let free = false;
    const release = () => { if (!free) held.release(); free = true; };
    cleanups.push(release);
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
      const seen = gate(), heard = { text: "" }, ended = gate();
      const socket = connect((app.server.address() as { port: number }).port, "127.0.0.1");
      cleanups.push(() => socket.destroy());
      app.server.prependListener(event, (request: IncomingMessage, other: ServerResponse | Socket) => {
        if (request.socket.remotePort === socket.localPort) other.once("close", seen.open);
      });
      socket.on("data", (chunk) => { heard.text += chunk.toString("latin1"); });
      socket.on("end", ended.open);
      socket.on("error", () => undefined);
      socket.write([...head, "host: 127.0.0.1", "", ""].join("\r\n"));
      return {
        socket, heard, ended: ended.opened,
        leave: (how: "destroy" | "reset" | "end" = "destroy") => {
          if (how === "reset") socket.resetAndDestroy(); else if (how === "end") socket.end(); else socket.destroy();
          return seen.opened;
        },
      };
    };
    const ask = (path = "/test/me", bearer = token) => phone([`GET ${path} HTTP/1.1`, `authorization: Bearer ${bearer}`]);
    const upgrade = (bearer = token) => phone(["GET /v1/events HTTP/1.1", "connection: upgrade", "upgrade: websocket",
      "sec-websocket-version: 13", `sec-websocket-key: ${randomBytes(16).toString("base64")}`,
      `sec-websocket-protocol: ${EVENT_PROTOCOL}, ${bearer}`], "upgrade");
    const same = async () => (await preAuth.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid === pid;
    const untouched = async () => {
      expect(statements).toEqual([]);
      expect(released).toEqual([undefined, undefined]);
      expect(await same()).toBe(true);
    };
    return { app, preAuth, release, statements, released, back: back.opened, errors, later, waiting, phone, ask, upgrade,
      same, untouched };
  }

  async function goneWhileWaiting(s: Awaited<ReturnType<typeof server>>, send: () => ReturnType<typeof s.phone>,
    how?: "destroy" | "reset" | "end") {
    const queued = s.waiting(1), phone = send();
    await queued;
    await phone.leave(how);
    s.release();
    await s.back;
    await s.untouched();
  }

  it("A: sends nothing on the connection that comes free, and hands it back as it was", async () => {
    const s = await server();
    await goneWhileWaiting(s, () => s.ask());
  });

  it("B: a person behind many phones that left is answered, and only that sign-in is read", async () => {
    const entered = vi.spyOn(SignInLine.prototype, "run");
    const stand = async (count: number) => {
      while (entered.mock.calls.length < count) await new Promise((resolve) => setImmediate(resolve));
    };
    const s = await server(), gone = [];
    for (let i = 0; i < 50; i++) gone.push(s.ask("/test/me", newToken()));
    await stand(50);
    expect((entered.mock.contexts[0] as SignInLine).counts()).toEqual([1, 0, 49]); // all of them really wait
    await Promise.all(gone.map((phone) => phone.leave()));
    const answer = s.app.inject({ url: "/test/me", headers: { authorization: `Bearer ${token}` } }).then((r) => r);
    await stand(51);
    s.release();
    expect((await answer).statusCode).toBe(200);
    expect(s.statements.filter((word) => word === "SELECT")).toHaveLength(1);
  });

  it("C: lets a lookup that has begun run to its end", async () => {
    const begun = gate(), go = gate();
    const s = await server(async () => { begun.open(); await go.opened; });
    cleanups.push(go.open);
    s.release();
    const phone = s.ask();
    await begun.opened;
    await phone.leave();
    go.open();
    await s.back;
    expect(s.statements).toEqual(ran);
    expect(s.released).toEqual([undefined, undefined]);
    expect(await s.same()).toBe(true);
  });

  it("D: reads as before for a caller with no signal", async () => {
    const s = await server();
    s.release();
    expect(await lookupSession(s.preAuth, digest(token))).toMatchObject({ tokenHash: digest(token), status: "active" });
    expect(s.statements).toEqual(ran);
  });

  it("E: the upgrade of the events socket lets go of it in the same way", async () => {
    const s = await server();
    await goneWhileWaiting(s, () => s.upgrade(), "reset");
  });

  it("F: the upgrade also lets go when its phone leaves in the ordinary way", async () => {
    const s = await server();
    await goneWhileWaiting(s, () => s.upgrade(), "end");
  });

  it("G: an upgrade that stays is answered, and an open socket still ends when its phone ends it", async () => {
    const s = await server();
    s.release();
    const stranger = s.upgrade(newToken());
    await stranger.ended;
    expect(stranger.heard.text).toMatch(/^HTTP\/1\.1 401/);
    let intact: boolean | undefined; // listens after the rule of app.ts
    s.app.server.on("upgrade", (_request, socket) => { socket.once("end", () => { intact = !socket.destroyed; }); });
    const mine = s.upgrade();
    while (!mine.heard.text.includes("\r\n\r\n")) await new Promise((resolve) => setImmediate(resolve));
    expect(mine.heard.text).toMatch(/^HTTP\/1\.1 101/);
    const closed = mine.leave("end");
    await Promise.all([closed, mine.ended]);
    expect(intact).toBe(true); // an answered upgrade is not destroyed at its end
  });

  it("H: a route with a deadline lets go of a phone that left", async () => {
    const s = await server();
    await goneWhileWaiting(s, () => s.ask(`/v3/friendships/${newOpaqueId("fshp")}/call-consent`));
  });

  it("I: a route open to a suspended person lets go in the same way", async () => {
    const s = await server();
    await goneWhileWaiting(s, () => s.ask("/v1/account/status"));
  });

  it("J: a phone that left is not told that its sign-in is wrong", async () => {
    const s = await server();
    await goneWhileWaiting(s, () => s.ask());
    expect(s.errors).toEqual([503]);
  });

  it("K: a sign-in begun after its handler has ended is not given the request's aborted signal", async () => {
    const s = await server();
    s.release();
    expect((await s.app.inject({ url: "/test/later", headers: { authorization: `Bearer ${token}` } })).statusCode).toBe(200);
    expect(await s.later[0]).toBe(person);
  });

  it("L: with a deadline, a phone gone as the connection comes free sends nothing and the connection is used again", async () => {
    const s = await server(), gone = new AbortController();
    s.preAuth.once("acquire", () => gone.abort());
    const lookup = lookupSession(s.preAuth, digest(token), { expiresAt: performance.now() + 60_000 }, gone.signal);
    s.release();
    await expect(lookup).rejects.toMatchObject({ status: 503 });
    await s.untouched();
  });
});
