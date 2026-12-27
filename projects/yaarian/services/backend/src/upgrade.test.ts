// F-T-051-71 and F-T-051-111: a request that wants an upgrade and is answered without one must not keep its connection.
// Node takes such a connection out of its own time limits, and `@fastify/websocket` closes it only if its hook has run.
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { connect, Socket } from "node:net";

import { RegisterResponse } from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, REQUEST_TIMEOUT_MS, startServer, UPGRADE_LIMIT_MS } from "./app.js";
import { Revocations } from "./auth/revocations.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
// Test-only short limit so the suite proves the timer without waiting 30 s per case (F-T-051-452).
const TEST_UPGRADE_LIMIT_MS = 3_000;
const upgradeRequest = (path: string, method = "GET") => [`${method} ${path} HTTP/1.1`, "Host: x", "Connection: Upgrade",
  "Upgrade: websocket", "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`, "", ""].join("\r\n");
const held = (app: FastifyInstance) => new Promise<number>((resolve) => app.server.getConnections((_error, count) => resolve(count)));
const acceptedConnections = new WeakMap<FastifyInstance, number>();
async function waitForAcceptance(app: FastifyInstance, expectedConnections = 1) {
  const acceptBy = performance.now() + 5_000;
  while ((acceptedConnections.get(app) ?? 0) < expectedConnections) {
    if (performance.now() >= acceptBy) throw new Error(`Server did not accept ${expectedConnections} connection(s)`);
    await pause(10);
  }
}

async function within<T>(app: FastifyInstance, ms: number, read: () => T | Promise<T>,
  ready: (value: T) => boolean = () => false, expectedConnections = 1): Promise<T> {
  await waitForAcceptance(app, expectedConnections);
  const turnMs = 10;
  // Count turns so a stalled worker still gets to observe the server after it resumes.
  // The limit is counted in turns, so it may take a little longer on the clock.
  for (let turn = 0; turn < ms / turnMs; turn++) {
    const value = await read();
    if (ready(value)) return value;
    await pause(turnMs);
  }
  return read();
}

async function expectStatus(app: FastifyInstance, ms: number, status: () => string | undefined, expected: string) {
  expect(await within(app, ms, status, (value) => value === expected)).toBe(expected);
}

/** The time until the server has accepted the expected connections and holds none, or null on timeout. */
async function letGo(app: FastifyInstance, limit: number, expectedConnections = 1): Promise<number | null> {
  const start = performance.now();
  while ((acceptedConnections.get(app) ?? 0) < expectedConnections || await held(app) > 0) {
    if (performance.now() - start > limit) return null;
    await pause(50);
  }
  return performance.now() - start;
}

describe.skipIf(skipDbTests)("upgrade requests that get no upgrade (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const apps: FastifyInstance[] = [];
  const clients: Socket[] = [];
  beforeAll(async () => { suite = await isolatedDatabase(); });
  afterEach(async () => {
    for (const client of clients.splice(0)) client.destroy();
    // Not waited for: with the fault, a close never ends.
    for (const app of apps.splice(0)) void app.close();
    await pause(100);
  });
  afterAll(async () => { await suite.close(); });

  const build = (lowest?: string) => {
    const app = buildApp({ ...suite, config: { ...suite.config, MIN_CLIENT_VERSION: lowest }, upgradeLimitMs: TEST_UPGRADE_LIMIT_MS });
    acceptedConnections.set(app, 0);
    app.server.on("connection", () => acceptedConnections.set(app, (acceptedConnections.get(app) ?? 0) + 1));
    apps.push(app);
    return app;
  };
  // Added from a later plugin, so that it runs after the `preClose` of @fastify/websocket (F-T-051-131).
  const pauseLateInClose = (app: FastifyInstance) => {
    void app.register(async () => { app.addHook("preClose", async () => pause(1_000)); });
  };
  /** A client that reads (unless told not to) and never closes its side. */
  function client(port: number, text: string, reads = true) {
    let answer = "";
    const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true }, () => { if (text) socket.write(text); });
    socket.on("error", () => undefined);
    if (reads) socket.on("data", (chunk) => { answer += chunk; });
    else socket.pause();
    clients.push(socket);
    return { socket, answer: () => answer, status: () => answer.split("\r\n")[0] };
  }
  const refusedAndLetGo = async (app: FastifyInstance, port: number, path: string, status: string, method?: string) => {
    const one = client(port, upgradeRequest(path, method));
    await expectStatus(app, 300, one.status, status);
    expect(await letGo(app, 2_000)).not.toBeNull();
  };

  // The first three failed before the one place in app.ts; the last with the setting only.
  it.each([
    ["a bad URL", undefined, "/v1/%", "HTTP/1.1 400 Bad Request"],
    ["an over-long parameter", undefined, `/v1/calls/${"a".repeat(300)}`, "HTTP/1.1 400 Bad Request"],
    ["a refused old app", "2.0.0", "/v1/discovery", "HTTP/1.1 403 Forbidden"],
  ])("lets go of %s", async (_name, lowest, path, status) => {
    const app = build(lowest);
    await refusedAndLetGo(app, await startServer(app, 0), path, status);
  });

  it("lets go of one that arrives while the server closes, and the server stops", async () => {
    const app = build();
    pauseLateInClose(app);
    const one = client(await startServer(app, 0), "");
    await new Promise((resolve) => one.socket.once("connect", resolve));
    const closed = app.close().then(() => "stopped");
    await pause(200);
    one.socket.write(upgradeRequest("/v1/discovery"));
    expect(await Promise.race([closed, pause(5_000).then(() => "still open")])).toBe("stopped");
    await expectStatus(app, 300, one.status, "HTTP/1.1 503 Service Unavailable");
  });

  it.each([
    ["a route that wants a sign-in", "/v1/discovery", "GET", "401 Unauthorized"],
    ["the events socket without a key", "/v1/events", "GET", "401 Unauthorized"],
    ["an unknown path", "/v1/nothing", "GET", "404 Not Found"],
    ["a POST", "/v1/blocks", "POST", "401 Unauthorized"],
    ["OPTIONS", "*", "OPTIONS", "404 Not Found"],
  ])("goes on letting go of %s", async (_name, path, method, status) => {
    const app = build();
    await refusedAndLetGo(app, await startServer(app, 0), path, `HTTP/1.1 ${status}`, method);
  });

  it("leaves no socket after many refused upgrades, and stops soon", async () => {
    const app = build("2.0.0");
    const port = await startServer(app, 0);
    for (let index = 0; index < 50; index += 1) client(port, upgradeRequest("/v1/discovery"));
    await pause(500);
    expect(await letGo(app, 3_000, 50)).not.toBeNull();
    const closed = app.close().then(() => "stopped");
    expect(await Promise.race([closed, pause(3_000).then(() => "still open")])).toBe("stopped");
  });

  it("lets go of a client that does not read its short answer, as soon as the answer is out", async () => {
    const app = build("2.0.0");
    client(await startServer(app, 0), upgradeRequest("/v1/discovery"), false);
    await pause(300);
    expect(await letGo(app, 2_000)).not.toBeNull();
  });

  // With UPGRADE_LIMIT_MS at 30 s, a 32 MiB buffered write can reset Node's idle timer past 60 s while the kernel fills.
  it.each([
    ["a long answer that is never read", "x".repeat(32 * 1024 * 1024)],
    ["no answer at all", undefined],
  ])("lets go after the time limit where the answer never goes out: %s", { timeout: 100_000 }, async (_name, body) => {
    const app = build();
    app.get("/v1/test-stuck", async () => body ?? new Promise(() => undefined));
    let armedAt: number | undefined;
    // Measure at the timeout call so a stall just before or after it cannot shift the start time.
    app.server.prependOnceListener("upgrade", (_request, socket: Socket) => {
      const setTimeout = socket.setTimeout;
      socket.setTimeout = function (this: Socket, ...args: Parameters<Socket["setTimeout"]>) {
        if (armedAt === undefined && args[0] > 0) armedAt = performance.now();
        return setTimeout.apply(this, args);
      };
    });
    client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);
    await waitForAcceptance(app);
    await pause(500);
    expect(await held(app)).toBe(1);
    const released = await letGo(app, 3 * TEST_UPGRADE_LIMIT_MS);
    if (armedAt === undefined) throw new Error("Server did not set the upgrade timeout");
    expect(released).not.toBeNull();
    expect(performance.now() - armedAt).toBeGreaterThan(TEST_UPGRADE_LIMIT_MS - 500);
  });

  it("keeps a real WebSocket open past the limit, also one that opens among refused ones, and never ends its answer", async () => {
    const app = build("2.0.0");
    const responses: Array<{ url: string; finished: () => boolean }> = [];
    app.addHook("onRequest", async (request, reply) => {
      responses.push({ url: request.url, finished: () => reply.raw.writableEnded });
    });
    const port = await startServer(app, 0);
    const made = await app.inject({ method: "POST", url: "/v1/accounts", headers: { "client-version": "2.0.0" },
      payload: { installId: randomUUID(), handle: "upgrade_socket", clientVersion: "2.0.0",
        acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    const { sessionToken } = RegisterResponse.parse(made.json());
    for (let index = 0; index < 20; index += 1) client(port, upgradeRequest("/v1/discovery"));
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", sessionToken]);
    let ended = false;
    socket.onclose = () => { ended = true; };
    const opened = await new Promise((resolve) => { socket.onopen = () => resolve(true); socket.onerror = () => resolve(false); });
    for (let index = 0; index < 20; index += 1) client(port, upgradeRequest("/v1/discovery"));
    await pause(TEST_UPGRADE_LIMIT_MS + 2_000);
    expect([opened, ended, socket.readyState, await held(app)]).toEqual([true, false, WebSocket.OPEN, 1]);
    expect(responses.filter(({ url }) => url === "/v1/events").map(({ finished }) => finished())).toEqual([false]);
    socket.close();
    expect(await letGo(app, 2_000, 41)).not.toBeNull();
  });

  it("471: server built without upgradeLimitMs applies UPGRADE_LIMIT_MS (30 s) and forgets closed sockets", async () => {
    const app = buildApp({ ...suite });
    apps.push(app);
    app.server.requestTimeout = 500;
    const spy = vi.spyOn(Socket.prototype, "setTimeout");
    try {
      const port = await startServer(app, 0);
      const upgraded = new Promise<{ socket: Socket; closed: Promise<unknown> }>((resolve) => {
        app.server.once("upgrade", (_request, socket: Socket) => resolve({ socket, closed: once(socket, "close") }));
      });
      const one = client(port, upgradeRequest("/v1/events"));
      const { socket, closed } = await upgraded;
      await pause(300);
      expect(spy.mock.calls.some(([ms]) => ms === UPGRADE_LIMIT_MS)).toBe(true);
      one.socket.destroy();
      await closed;
      expect(await held(app)).toBe(0);

      const destroy = vi.spyOn(socket, "destroy");
      const cut = vi.spyOn(app.server, "closeAllConnections");
      try {
        // A partial body keeps close waiting long enough to run the cutoff that destroys tracked upgrades.
        const received = once(app.server, "request");
        client(port, "POST /v1/accounts HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{");
        await received;
        await app.close();
        expect(cut).toHaveBeenCalledOnce();
        expect(destroy).not.toHaveBeenCalled();
      } finally {
        cut.mockRestore();
        destroy.mockRestore();
      }
    } finally {
      spy.mockRestore();
    }
  });

  // F-T-051-311, F-T-051-414: unlike an open socket, which may be silent for ever (above), a sign-in on its way has the limit.
  it("ends a permitted sign-in that takes longer than the limit, as a slow database can make it", async () => {
    expect(UPGRADE_LIMIT_MS).toBe(30_000);
    const app = build();
    const listen = vi.spyOn(Revocations.prototype, "listen")
      .mockImplementation(() => pause(TEST_UPGRADE_LIMIT_MS + 3_000));
    try {
      const port = await startServer(app, 0);
      const made = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
        handle: "upgrade_slow", clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
      const { sessionToken } = RegisterResponse.parse(made.json());
      const one = client(port, upgradeRequest("/v1/events").replace("\r\n\r\n",
        `\r\nSec-WebSocket-Protocol: yaarian.v1, ${sessionToken}\r\n\r\n`));
      await pause(500); // the server has the connection, and the sign-in waits
      const after = await letGo(app, TEST_UPGRADE_LIMIT_MS + 2_000);
      expect([after !== null && after > TEST_UPGRADE_LIMIT_MS - 1_000, one.answer(), listen.mock.calls.length]).toEqual([true, "", 1]);
    } finally {
      listen.mockRestore();
    }
  });

  it.each([0, 300])("answers an ordinary refused request and leaves its kept-alive connection usable with a %i ms reuse delay", async (delay) => {
    const app = build("2.0.0");
    const one = client(await startServer(app, 0), "GET /v1/discovery HTTP/1.1\r\nHost: x\r\n\r\n");
    await expectStatus(app, 300, one.status, "HTTP/1.1 403 Forbidden");
    if (delay > 0) await pause(delay);
    one.socket.write("GET /v1/catalog HTTP/1.1\r\nHost: x\r\nClient-Version: 2.0.0\r\n\r\n");
    const answered = () => one.answer().includes("HTTP/1.1 200 OK");
    expect(await within(app, 300, answered, (value) => value)).toBe(true);
    await pause(300);
    expect(await held(app)).toBe(1);
  });

  // F-T-051-121: the plugin fails before `app.routing` where an earlier answer still holds the connection. Node's own limit
  // for a kept-alive connection is left as it is in production.
  const plain = "GET /v1/catalog HTTP/1.1\r\nHost: x\r\n\r\n";
  const wants = upgradeRequest("/v1/discovery");
  // F-T-051-321: what reached the routing is said too. An upgrade behind an unanswered request must not (the plugin
  // would route it), and nothing behind an upgrade does.
  const [p, u] = ["/v1/catalog", "/v1/discovery"];
  it.each([
    ["a plain request, then an upgrade", plain + wants, [p]],
    ["an upgrade, then a plain request", wants + plain, [u]],
    ["several plain requests, then an upgrade", plain + plain + plain + wants, [p, p, p]],
    ["a plain request, then two upgrades", plain + wants + wants, [p]],
  ])("lets go of one packet with %s, and the server stops", async (_name, packet, reached) => {
    const app = build();
    const routed: string[] = [];
    app.addHook("onRequest", async (request) => { routed.push(request.url); });
    client(await startServer(app, 0), packet);
    expect(await within(app, 500, () => routed)).toEqual(reached);
    expect(await letGo(app, TEST_UPGRADE_LIMIT_MS + 5_000)).not.toBeNull();
    const closed = app.close().then(() => "stopped");
    expect(await Promise.race([closed, pause(3_000).then(() => "still open")])).toBe("stopped");
  });

  it("stops when such a packet arrives while the server closes", async () => {
    const app = build();
    pauseLateInClose(app);
    const one = client(await startServer(app, 0), "");
    await new Promise((resolve) => one.socket.once("connect", resolve));
    const closed = app.close().then(() => "stopped");
    await pause(200);
    one.socket.write(plain + wants);
    expect(await Promise.race([closed, pause(5_000).then(() => "still open")])).toBe("stopped");
    await expectStatus(app, 300, one.status, "HTTP/1.1 503 Service Unavailable");
  });

  it.each([0, 300])("opens a real WebSocket on a connection whose earlier request is answered with a %i ms reuse delay", async (delay) => {
    const app = build();
    const port = await startServer(app, 0);
    const made = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: delay === 0 ? "upgrade_immediate" : "upgrade_delayed",
      clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    const { sessionToken } = RegisterResponse.parse(made.json());
    const one = client(port, plain);
    await expectStatus(app, 300, one.status, "HTTP/1.1 200 OK");
    if (delay > 0) await pause(delay);
    one.socket.write(upgradeRequest("/v1/events").replace("\r\n\r\n",
      `\r\nSec-WebSocket-Protocol: yaarian.v1, ${sessionToken}\r\n\r\n`));
    const switched = () => one.answer().includes("HTTP/1.1 101 ");
    expect(await within(app, 1_000, switched, (value) => value)).toBe(true);
    await pause(1_000);
    expect(await held(app)).toBe(1);
  });

  // Pause 80 ms per chunk (was 40 ms, ~18 s) so 24 MiB still takes past the 30 s UPGRADE_LIMIT_MS.
  it("sends the whole of a long answer to a slow reader, past the time limit", async () => {
    const app = build();
    app.get("/v1/test-long", async () => "x".repeat(24 * 1024 * 1024));
    let bytes = 0;
    const start = performance.now();
    const one = client(await startServer(app, 0), upgradeRequest("/v1/test-long"), false);
    one.socket.on("data", (chunk) => {
      bytes += chunk.length;
      one.socket.pause();
      setTimeout(() => one.socket.resume(), 80);
    });
    one.socket.resume();
    await new Promise((resolve) => one.socket.once("end", resolve));
    expect(bytes).toBeGreaterThan(24 * 1024 * 1024);
    expect(performance.now() - start).toBeGreaterThan(TEST_UPGRADE_LIMIT_MS);
  });

  const stops = (app: FastifyInstance, limit: number) =>
    Promise.race([app.close().then(() => "stopped"), pause(limit).then(() => "still open")]);
  const partial = "POST /v1/accounts HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{";

  it("gives a whole request a limit, and says so to the client (F-T-051-135)", async () => {
    const app = build();
    expect(REQUEST_TIMEOUT_MS).toBe(30_000); // as a number: a slow phone's upload has this long (F-T-051-327)
    expect([app.server.requestTimeout, app.server.headersTimeout]).toEqual([REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS]);
    app.server.requestTimeout = app.server.headersTimeout = 1_000;
    const one = client(await startServer(app, 0), partial);
    await pause(300);
    expect(await letGo(app, 4_000)).not.toBeNull();
    await expectStatus(app, 300, one.status, "HTTP/1.1 408 Request Timeout");
  });

  it("does not let that limit touch an answer under way", async () => {
    const app = build();
    app.server.requestTimeout = app.server.headersTimeout = 1_000;
    app.get("/v1/test-slow", async () => { await pause(3_000); return "done"; });
    const one = client(await startServer(app, 0), "GET /v1/test-slow HTTP/1.1\r\nHost: x\r\n\r\n");
    await expectStatus(app, 3_500, one.status, "HTTP/1.1 200 OK");
  });

  it("stops although a request never ends, for Node's own check stops at the close (F-T-051-135)", async () => {
    const app = build();
    app.server.requestTimeout = 1_000;
    const received = once(app.server, "request");
    client(await startServer(app, 0), partial);
    await received;
    expect(await stops(app, 4_000)).toBe("stopped");
  });

  // A timer left behind would hold the process of a clean stop for its whole time.
  it("takes the timer of the cut away after the close (F-T-051-144)", async () => {
    const app = build();
    app.server.requestTimeout = 123_456;
    await startServer(app, 0);
    const set = vi.spyOn(globalThis, "setTimeout");
    const cleared = vi.spyOn(globalThis, "clearTimeout");
    try {
      await app.close();
      const cut = set.mock.calls.findIndex((call) => call[1] === 123_456);
      expect(cut).toBeGreaterThanOrEqual(0);
      expect(cleared).toHaveBeenCalledWith(set.mock.results[cut]!.value);
    } finally {
      set.mockRestore();
      cleared.mockRestore();
    }
  });

  it("stops soon after the last answer of a request that was under way (F-T-051-135)", async () => {
    const app = build();
    app.get("/v1/test-slow", async () => { await pause(1_000); return "done"; });
    const received = once(app.server, "request");
    const one = client(await startServer(app, 0), "GET /v1/test-slow HTTP/1.1\r\nHost: x\r\n\r\n");
    await received;
    expect(await stops(app, 5_000)).toBe("stopped");
    await expectStatus(app, 300, one.status, "HTTP/1.1 200 OK");
  });

  const unknownExpect = "GET /v1/catalog HTTP/1.1\r\nHost: x\r\nExpect: foo\r\n\r\n";
  it.each([
    ["an unknown Expect header, then an upgrade (F-T-051-132)", "", unknownExpect + wants],
    ["a bad URL and an upgrade (F-T-051-134)", "", "GET /v1/% HTTP/1.1\r\nHost: x\r\n\r\n" + wants],
    ["an answered request, then a plain one and an upgrade (F-T-051-134)", plain, plain + wants],
  ])("lets go at once of %s", async (_name, first, packet) => {
    const app = build();
    const one = client(await startServer(app, 0), first);
    await new Promise((resolve) => one.socket.once("connect", resolve));
    await pause(300);
    one.socket.write(packet);
    await pause(200);
    expect(await letGo(app, 2_000)).not.toBeNull();
  });

  it("answers 417 to an unknown Expect header and 100 to the one it knows", async () => {
    const app = build();
    const port = await startServer(app, 0);
    const known = client(port, "POST /v1/blocks HTTP/1.1\r\nHost: x\r\nExpect: 100-continue\r\nContent-Length: 2\r\n\r\n");
    const unknown = client(port, unknownExpect);
    const statuses = () => [known.status(), unknown.status()];
    const expected = ["HTTP/1.1 100 Continue", "HTTP/1.1 417 Expectation Failed"];
    expect(await within(app, 300, statuses, ([first, second]) => first === expected[0] && second === expected[1], 2)).toEqual(expected);
  });

  it("forgets an answered request (F-T-051-133)", async () => {
    const app = build();
    const sockets: Socket[] = [];
    app.server.on("connection", (socket) => sockets.push(socket));
    const deleted = vi.spyOn(WeakMap.prototype, "delete");
    try {
      client(await startServer(app, 0), plain);
      const forgot = () => sockets[0] !== undefined && deleted.mock.calls.some(([key]) => key === sockets[0]);
      expect(await within(app, 300, forgot, (value) => value)).toBe(true);
    } finally {
      deleted.mockRestore();
    }
  });

  it("keeps the later answer in mind when an earlier one is done", async () => {
    const app = build();
    app.get("/v1/test-slow", async () => { await pause(1_500); return "done"; });
    const slow = "GET /v1/test-slow HTTP/1.1\r\nHost: x\r\n\r\n";
    const one = client(await startServer(app, 0), plain + slow);
    await pause(500);
    one.socket.write(wants);
    expect(await letGo(app, 500)).not.toBeNull();
  });

  // The guard for the plugin: app.ts closes these connections by wrapping `app.routing`, and counts on the plugin to
  // fail before it where an earlier answer is owed.
  it("still gets every upgrade through app.routing", async () => {
    const app = build();
    const seen: string[] = [];
    const routing = app.routing;
    app.routing = function (this: FastifyInstance, request, response) {
      seen.push(request.url ?? "");
      return routing.call(this, request, response);
    } as typeof app.routing;
    client(await startServer(app, 0), upgradeRequest("/v1/discovery"));
    expect(await within(app, 300, () => seen), "@fastify/websocket no longer sends upgrade requests through app.routing: look at limitConnections in "
      + "app.ts, and at how the plugin's onUpgrade dispatches (F-T-051-71, 111)").toEqual(["/v1/discovery"]);
  });
});
