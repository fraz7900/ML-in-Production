// F-T-051-71 and F-T-051-111: a request that wants an upgrade and is answered without one must not keep its connection.
// Node takes such a connection out of its own time limits, and `@fastify/websocket` closes it only if its hook has run.
import { randomUUID } from "node:crypto";
import { connect, type Socket } from "node:net";

import { RegisterResponse } from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer, UPGRADE_LIMIT_MS } from "./app.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const upgradeRequest = (path: string, method = "GET") => [`${method} ${path} HTTP/1.1`, "Host: x", "Connection: Upgrade",
  "Upgrade: websocket", "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`, "", ""].join("\r\n");
const held = (app: FastifyInstance) => new Promise<number>((resolve) => app.server.getConnections((_error, count) => resolve(count)));
/** The time until the server holds no connection, or null if it still does after `limit`. */
async function letGo(app: FastifyInstance, limit: number): Promise<number | null> {
  const start = performance.now();
  while (await held(app) > 0) {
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
    const app = buildApp({ ...suite, config: { ...suite.config, MIN_CLIENT_VERSION: lowest } });
    apps.push(app);
    return app;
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
  const refusedAndLetGo = async (app: FastifyInstance, port: number, path: string, method?: string) => {
    const one = client(port, upgradeRequest(path, method));
    await pause(300);
    return [one.status(), await letGo(app, 2_000) === null ? "kept" : "let go"];
  };

  // The first three failed before the one place in app.ts; the last with the setting only.
  it.each([
    ["a bad URL", undefined, "/v1/%", "HTTP/1.1 400 Bad Request"],
    ["an over-long parameter", undefined, `/v1/calls/${"a".repeat(300)}`, "HTTP/1.1 400 Bad Request"],
    ["a refused old app", "2.0.0", "/v1/discovery", "HTTP/1.1 403 Forbidden"],
  ])("lets go of %s", async (_name, lowest, path, status) => {
    const app = build(lowest);
    expect(await refusedAndLetGo(app, await startServer(app, 0), path)).toEqual([status, "let go"]);
  });

  it("lets go of one that arrives while the server closes, and the server stops", async () => {
    const app = build();
    app.addHook("preClose", async () => pause(1_000));
    const one = client(await startServer(app, 0), "");
    await new Promise((resolve) => one.socket.once("connect", resolve));
    const closed = app.close().then(() => "stopped");
    await pause(200);
    one.socket.write(upgradeRequest("/v1/discovery"));
    expect([await Promise.race([closed, pause(5_000).then(() => "still open")]), one.status()])
      .toEqual(["stopped", "HTTP/1.1 503 Service Unavailable"]);
  });

  it.each([
    ["a route that wants a sign-in", "/v1/discovery", "GET", "401 Unauthorized"],
    ["the events socket without a key", "/v1/events", "GET", "401 Unauthorized"],
    ["an unknown path", "/v1/nothing", "GET", "404 Not Found"],
    ["a POST", "/v1/blocks", "POST", "401 Unauthorized"],
    ["OPTIONS", "*", "OPTIONS", "404 Not Found"],
  ])("goes on letting go of %s", async (_name, path, method, status) => {
    const app = build();
    expect(await refusedAndLetGo(app, await startServer(app, 0), path, method)).toEqual([`HTTP/1.1 ${status}`, "let go"]);
  });

  it("leaves no socket after many refused upgrades, and stops soon", async () => {
    const app = build("2.0.0");
    const port = await startServer(app, 0);
    for (let index = 0; index < 50; index += 1) client(port, upgradeRequest("/v1/discovery"));
    await pause(500);
    expect(await letGo(app, 3_000)).not.toBeNull();
    const closed = app.close().then(() => "stopped");
    expect(await Promise.race([closed, pause(3_000).then(() => "still open")])).toBe("stopped");
  });

  it("lets go of a client that does not read its short answer, as soon as the answer is out", async () => {
    const app = build("2.0.0");
    client(await startServer(app, 0), upgradeRequest("/v1/discovery"), false);
    await pause(300);
    expect(await letGo(app, 2_000)).not.toBeNull();
  });

  it.each([
    ["a long answer that is never read", "x".repeat(32 * 1024 * 1024)],
    ["no answer at all", undefined],
  ])("lets go after the time limit where the answer never goes out: %s", async (_name, body) => {
    const app = build();
    app.get("/v1/test-stuck", async () => body ?? new Promise(() => undefined));
    client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);
    await pause(500);
    expect(await held(app)).toBe(1);
    const after = await letGo(app, 3 * UPGRADE_LIMIT_MS);
    expect(after).toBeGreaterThan(UPGRADE_LIMIT_MS - 2_000);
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
    await pause(UPGRADE_LIMIT_MS + 2_000);
    expect([opened, ended, socket.readyState, await held(app)]).toEqual([true, false, WebSocket.OPEN, 1]);
    expect(responses.filter(({ url }) => url === "/v1/events").map(({ finished }) => finished())).toEqual([false]);
    socket.close();
    expect(await letGo(app, 2_000)).not.toBeNull();
  });

  it("answers an ordinary refused request and leaves its kept-alive connection usable", async () => {
    const app = build("2.0.0");
    const one = client(await startServer(app, 0), "GET /v1/discovery HTTP/1.1\r\nHost: x\r\n\r\n");
    await pause(300);
    expect(one.status()).toBe("HTTP/1.1 403 Forbidden");
    one.socket.write("GET /v1/catalog HTTP/1.1\r\nHost: x\r\nClient-Version: 2.0.0\r\n\r\n");
    await pause(300);
    expect([one.answer().includes("HTTP/1.1 200 OK"), await held(app)]).toEqual([true, 1]);
  });

  // F-T-051-121: the plugin fails before `app.routing` where an earlier answer still holds the connection. Node's own limit
  // for a kept-alive connection is left as it is in production.
  const plain = "GET /v1/catalog HTTP/1.1\r\nHost: x\r\n\r\n";
  const wants = upgradeRequest("/v1/discovery");
  it.each([
    ["a plain request, then an upgrade", plain + wants],
    ["an upgrade, then a plain request", wants + plain],
    ["several plain requests, then an upgrade", plain + plain + plain + wants],
    ["a plain request, then two upgrades", plain + wants + wants],
  ])("lets go of one packet with %s, and the server stops", async (_name, packet) => {
    const app = build();
    client(await startServer(app, 0), packet);
    await pause(500);
    expect(await letGo(app, UPGRADE_LIMIT_MS + 5_000)).not.toBeNull();
    const closed = app.close().then(() => "stopped");
    expect(await Promise.race([closed, pause(3_000).then(() => "still open")])).toBe("stopped");
  });

  it("stops when such a packet arrives while the server closes", async () => {
    const app = build();
    app.addHook("preClose", async () => pause(1_000));
    const one = client(await startServer(app, 0), "");
    await new Promise((resolve) => one.socket.once("connect", resolve));
    const closed = app.close().then(() => "stopped");
    await pause(200);
    one.socket.write(plain + wants);
    expect(await Promise.race([closed, pause(5_000).then(() => "still open")])).toBe("stopped");
  });

  it("opens a real WebSocket on a connection whose earlier request is answered", async () => {
    const app = build();
    const port = await startServer(app, 0);
    const made = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: "upgrade_used", clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    const { sessionToken } = RegisterResponse.parse(made.json());
    const one = client(port, plain);
    await pause(300);
    one.socket.write(upgradeRequest("/v1/events").replace("\r\n\r\n",
      `\r\nSec-WebSocket-Protocol: yaarian.v1, ${sessionToken}\r\n\r\n`));
    await pause(1_000);
    expect([one.answer().includes("HTTP/1.1 101 "), await held(app)]).toEqual([true, 1]);
  });

  it("sends the whole of a long answer to a slow reader, past the time limit", async () => {
    const app = build();
    app.get("/v1/test-long", async () => "x".repeat(24 * 1024 * 1024));
    let bytes = 0;
    const start = performance.now();
    const one = client(await startServer(app, 0), upgradeRequest("/v1/test-long"), false);
    one.socket.on("data", (chunk) => {
      bytes += chunk.length;
      one.socket.pause();
      setTimeout(() => one.socket.resume(), 40);
    });
    one.socket.resume();
    await new Promise((resolve) => one.socket.once("end", resolve));
    expect(bytes).toBeGreaterThan(24 * 1024 * 1024);
    expect(performance.now() - start).toBeGreaterThan(UPGRADE_LIMIT_MS);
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
    await pause(300);
    expect(seen, "@fastify/websocket no longer sends upgrade requests through app.routing: look at endRefusedUpgrades in "
      + "app.ts, and at how the plugin's onUpgrade dispatches (F-T-051-71, 111)").toEqual(["/v1/discovery"]);
  });
});
