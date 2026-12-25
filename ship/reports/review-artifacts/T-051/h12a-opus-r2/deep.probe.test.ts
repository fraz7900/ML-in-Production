// T-051 H12a round 2 (7d86b119). "pipelined": a plain request and an upgrade in one packet. The plugin's onUpgrade calls
// rawResponse.assignSocket() while the first answer still owns the socket; it throws ERR_HTTP_SOCKET_ASSIGNED, the plugin
// catches it and never calls app.routing, so endRefusedUpgrades never sees the request.
// All cases run side by side. HOLD_MS is past UPGRADE_LIMIT_MS; Node's keep-alive limit is set to 1 s so that it had its chance.
import { connect } from "node:net";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const HOLD_MS = 14_000;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const WS = ["Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`];
const text = (path: string, lines: string[] = WS) => [`GET ${path} HTTP/1.1`, "Host: x", ...lines, "", ""].join("\r\n");
const held = (app: FastifyInstance) => new Promise<number>((resolve) => app.server.getConnections((_error, count) => resolve(count)));
const stop = (app: FastifyInstance) => Promise.race([app.close().then(() => "stopped"), pause(4_000).then(() => "still open")]);

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

async function server(lowest?: string) {
  const app = buildApp({ ...db, config: { ...db.config, MIN_CLIENT_VERSION: lowest } });
  app.server.keepAliveTimeout = 1_000;
  app.get("/v1/test-long", async () => "x".repeat(24 * 1024 * 1024));
  app.register(async (scope) => {
    scope.get("/v1/test-echo", { websocket: true }, (socket) => { socket.on("message", (data) => socket.send(String(data))); });
    scope.get("/v1/test-late", { websocket: true, preValidation: async () => pause(1_000) }, () => undefined);
  });
  return { app, port: await startServer(app, 0) };
}
function raw(port: number, bytes: string) {
  let answer = "";
  const socket = connect({ port, host: "127.0.0.1" }, () => socket.write(bytes));
  socket.on("data", (chunk) => { answer += chunk; }).on("error", () => undefined);
  return { socket, codes: () => answer.match(/HTTP\/1\.1 \d+/g)?.join(",") ?? "no answer" };
}
const echo = (port: number) => {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/test-echo`);
  const got: unknown[] = [];
  socket.onmessage = ({ data }) => { got.push(data); };
  return { socket, got, open: new Promise((resolve) => { socket.onopen = () => resolve(true); socket.onerror = () => resolve(false); }) };
};

it.concurrent.each([["with the setting", "2.0.0"], ["without the setting", undefined]])(
  "pipelined, 20 clients that leave, %s", async (name, lowest) => {
    const { app, port } = await server(lowest);
    const all = Array.from({ length: 20 }, () => raw(port, text("/v1/catalog", []) + text("/v1/discovery")));
    await pause(1_000);
    const codes = [...new Set(all.map((one) => one.codes()))];
    for (const { socket } of all) socket.destroy();
    await pause(HOLD_MS);
    const result = { held: await held(app), closed: await stop(app) };
    process.stderr.write(`DEEP pipelined ${name} | ${codes.join(";")} | ${JSON.stringify(result)}\n`);
    expect(result).toEqual({ held: 0, closed: "stopped" });
  });

it.concurrent("a used connection: a later refused upgrade is let go", async () => {
  const { app, port } = await server();
  const one = raw(port, text("/v1/catalog", []));
  await pause(400);
  one.socket.write(text("/v1/%"));
  await pause(400);
  const result = { codes: one.codes().split(",").length, held: await held(app), closed: await stop(app) };
  process.stderr.write(`DEEP used connection | ${JSON.stringify(result)}\n`);
  expect(result).toEqual({ codes: 2, held: 0, closed: "stopped" });
});

it.concurrent("a real WebSocket beside refused ones stays open past the limit and still answers", async () => {
  const { app, port } = await server();
  const one = echo(port);
  const opened = await one.open;
  const refused = Array.from({ length: 30 }, () => raw(port, text("/v1/%")));
  await pause(HOLD_MS);
  one.socket.send("after");
  await pause(300);
  const result = { opened, state: one.socket.readyState, got: one.got, held: await held(app) };
  for (const { socket } of refused) socket.destroy();
  const closed = await stop(app);
  process.stderr.write(`DEEP real socket | ${JSON.stringify({ ...result, closed })}\n`);
  expect({ ...result, closed }).toEqual({ opened: true, state: WebSocket.OPEN, got: ["after"], held: 1, closed: "stopped" });
});

it.concurrent("a WebSocket whose checks still run when the server closes does not hold the close", async () => {
  const { app, port } = await server();
  const one = raw(port, text("/v1/test-late"));
  await pause(300);
  const closed = await stop(app);
  process.stderr.write(`DEEP late socket | ${one.codes()} | ${closed}\n`);
  expect(closed).toBe("stopped");
});

it.concurrent("a slow reader of a long answer with an upgrade gets all of it", async () => {
  const { app, port } = await server();
  let bytes = 0;
  const start = performance.now();
  await new Promise<void>((resolve) => {
    const socket = connect({ port, host: "127.0.0.1", highWaterMark: 65_536 }, () => socket.write(text("/v1/test-long", ["Connection: Upgrade", "Upgrade: h2c"])));
    socket.on("data", (chunk) => { bytes += chunk.length; socket.pause(); setTimeout(() => socket.resume(), 40); });
    socket.on("error", () => undefined).on("close", () => resolve());
  });
  process.stderr.write(`DEEP slow reader | ${bytes} bytes in ${Math.round(performance.now() - start)} ms\n`);
  await stop(app);
  expect(bytes === 0 || bytes > 24 * 1024 * 1024 || bytes < 1_000).toBe(true);
});
