// T-051 H12a round 2 (7d86b119): raw upgrade requests; which of them leave a connection on the server?
import { connect, type Socket } from "node:net";

import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const HOLD_MS = Number(process.env.HOLD_MS ?? 14_000);
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const KEY = `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`;
const WS = ["Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", KEY];
const text = (first: string, lines: string[] = WS) => [first, "Host: x", ...lines, "", ""].join("\r\n");
const PLAIN = "GET /v1/catalog HTTP/1.1\r\nHost: x\r\n\r\n";
const SLOW = "GET /v1/test-slow HTTP/1.1\r\nHost: x\r\n\r\n";
const many = Array.from({ length: 1_100 }, () => "a:");

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
const clients: Socket[] = [];
beforeAll(async () => { db = await isolatedDatabase(); });
afterEach(() => { for (const one of clients.splice(0)) one.destroy(); });
afterAll(async () => { await db?.close(); });

const CASES: Array<[string, string]> = [
  ["bad URL", text("GET /v1/% HTTP/1.1")],
  ["bad URL, h2c", text("GET /v1/% HTTP/1.1", ["Connection: Upgrade, HTTP2-Settings", "Upgrade: h2c", "HTTP2-Settings: AAA"])],
  ["bad URL, HTTP/1.0", text("GET /v1/% HTTP/1.0")],
  ["bad URL, Connection: upgrade without Upgrade", text("GET /v1/% HTTP/1.1", ["Connection: Upgrade"])],
  ["bad URL, empty Upgrade", text("GET /v1/% HTTP/1.1", ["Connection: Upgrade", "Upgrade:"])],
  ["bad URL, Upgrade after 1100 headers", text("GET /v1/% HTTP/1.1", [...many, ...WS])],
  ["old app, Upgrade after 1100 headers", text("GET /v1/discovery HTTP/1.1", [...many, ...WS])],
  ["events socket, bad key", text("GET /v1/events HTTP/1.1", ["Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: x"])],
  ["catalog, h2c", text("GET /v1/catalog HTTP/1.1", ["Connection: Upgrade", "Upgrade: h2c"])],
  ["CONNECT", text("CONNECT x:80 HTTP/1.1", [])],
  ["plain, then upgrade, one packet", PLAIN + text("GET /v1/discovery HTTP/1.1")],
  ["slow plain, then upgrade, one packet", SLOW + text("GET /v1/discovery HTTP/1.1")],
  ["two upgrades, one packet", text("GET /v1/discovery HTTP/1.1") + text("GET /v1/discovery HTTP/1.1")],
  ["POST with half a body, upgrade", text("POST /v1/accounts HTTP/1.1", [...WS, "Content-Type: application/json", "Content-Length: 50"]) + "{"],
];

for (const leaves of [false, true]) {
  it.each(CASES)(`${leaves ? "client leaves" : "client stays"}: %s`, async (_name, bytes) => {
    const app = buildApp({ ...db, config: { ...db.config, MIN_CLIENT_VERSION: "2.0.0" } });
    app.get("/v1/test-slow", async () => { await pause(500); return "slow"; });
    const port = await startServer(app, 0);
    let answer = "";
    const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: !leaves }, () => socket.write(bytes));
    socket.on("data", (chunk) => { answer += chunk; }).on("error", () => undefined);
    clients.push(socket);
    if (leaves) { await pause(1_200); socket.destroy(); }
    const start = performance.now();
    let held = 1;
    while (held > 0 && performance.now() - start < HOLD_MS) {
      await pause(100);
      held = await new Promise<number>((resolve) => app.server.getConnections((_error, count) => resolve(count)));
    }
    const ms = Math.round(performance.now() - start);
    const closed = await Promise.race([app.close().then(() => "stopped"), pause(3_000).then(() => "still open")]);
    process.stderr.write(`RAW ${leaves ? "leaves" : "stays"} | ${_name} | ${answer.match(/HTTP\/1\.1 \d+/g)?.join(",") ?? "no answer"} | held ${held} after ${ms} ms | ${closed}\n`);
    expect({ held, closed }).toEqual({ held: 0, closed: "stopped" });
  }, HOLD_MS + 15_000);
}
