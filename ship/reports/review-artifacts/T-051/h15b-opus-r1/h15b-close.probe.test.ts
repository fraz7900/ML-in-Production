// Fresh Opus, T-051 H15b: how long app.close() takes with each kind of open connection, with production limits. Records only.
import { appendFileSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, inject, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { buildWebhookApp } from "@src/rooms/webhook.js";
import { isolatedDatabase } from "@src/test-db.js";

const version = inject("version" as never) as string;
const OUT = new URL(`./h15b-close-${version}.txt`, import.meta.url).pathname;
writeFileSync(OUT, "");
const say = (line: string) => appendFileSync(OUT, `${line}\n`);
const LIMIT_MS = 90_000;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const WS = ["Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`];
const get = (path: string, lines: string[] = []) => [`GET ${path} HTTP/1.1`, "Host: x", ...lines, "", ""].join("\r\n");
const post = (path: string, length: number, body: string) =>
  [`POST ${path} HTTP/1.1`, "Host: x", "Content-Type: application/json", `Content-Length: ${length}`, "", body].join("\r\n");
type Step = string | number;

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

const make = (): FastifyInstance => {
  const app = buildApp({ ...db, config: { ...db.config } });
  app.get("/v1/test-slow", async () => { await pause(3_000); return "slow"; });
  app.get("/v1/test-never", () => new Promise(() => undefined));
  app.get("/v1/test-big", async () => "x".repeat(32 * 1024 * 1024));
  app.post("/v1/test-take", async () => "taken");
  app.register(async (scope) => {
    scope.get("/v1/test-echo", { websocket: true }, () => undefined);
    scope.get("/v1/test-slow-echo", { websocket: true, preValidation: async () => pause(3_000) }, () => undefined);
  });
  return app;
};
function open(port: number, steps: Step[], reads = true) {
  let answer = "";
  let ended: number | undefined;
  const start = performance.now();
  const socket: Socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true });
  socket.on("error", () => undefined).on("end", () => { ended ??= performance.now() - start; }).on("close", () => { ended ??= performance.now() - start; });
  if (reads) socket.on("data", (chunk) => { if (answer.length < 50_000) answer += chunk.toString("latin1"); }); else socket.pause();
  const ready = new Promise((resolve) => socket.once("connect", resolve));
  const sent = ready.then(async () => { for (const step of steps) if (typeof step === "number") await pause(step); else if (!socket.destroyed) socket.write(step, "latin1"); });
  return { socket, ready, sent, codes: () => answer.match(/HTTP\/1\.1 \d+/g)?.map((one) => one.slice(9)).join(",") ?? "none", ended: () => ended };
}

// Steps are sent from the start; the close begins 500 ms after the connection is there.
const repeat = (piece: string, every: number, times: number): Step[] => Array.from({ length: times }, () => [every, piece] as Step[]).flat();
const CASES: Array<[string, Step[], boolean?]> = [
  ["nobody", []],
  ["idle, used", [get("/v1/catalog")]],
  ["idle, never used", [""]],
  ["never used, a plain request 1 s into the close", [1_500, get("/v1/catalog")]],
  ["half headers", ["GET /v1/catalog HTTP/1.1\r\nHost: x\r\n"]],
  ["half headers, the rest 2 s into the close", ["GET /v1/catalog HTTP/1.1\r\nHost: x\r\n", 2_500, "\r\n"]],
  ["body never finished", [post("/v1/test-take", 100, "{")]],
  ["body finished 5 s into the close", [post("/v1/test-take", 2, "{"), 5_500, "}"]],
  ["body, a byte each second", [post("/v1/test-take", 1_000, "{"), ...repeat(" ", 1_000, 60)]],
  ["slow (3 s) under way", [get("/v1/test-slow")]],
  ["slow x3 in one packet", [get("/v1/test-slow").repeat(3)]],
  ["slow under way, a plain request each 300 ms", [get("/v1/test-slow"), ...repeat(get("/v1/catalog"), 300, 100)]],
  ["never answered", [get("/v1/test-never")]],
  ["32 MB never read", [get("/v1/test-big")], false],
  ["catalog x20,000 never read", [get("/v1/catalog").repeat(20_000)], false],
  ["websocket, silent, does not answer the close", [get("/v1/test-echo", WS)]],
  ["websocket under way (3 s of checks)", [get("/v1/test-slow-echo", WS)]],
  ["upgrade never answered", [get("/v1/test-never", WS)]],
  ["unknown Expect 1 s into the close", [1_500, get("/v1/catalog", ["Expect: foo"])]],
];
it("the close", { timeout: 200_000 }, async () => {
  const lines = await Promise.all(CASES.map(async ([name, steps, reads]) => {
    const app = make();
    const port = await startServer(app, 0);
    const one = name === "nobody" ? undefined : open(port, steps, reads);
    await one?.ready;
    await pause(500);
    const start = performance.now();
    const result = await Promise.race([app.close().then(() => "closed"), pause(LIMIT_MS).then(() => "STILL OPEN")]);
    const time = ((performance.now() - start) / 1_000).toFixed(1);
    await pause(100);
    const line = `${name.padEnd(52)} ${result} after ${time} s, codes ${one?.codes().slice(0, 60) ?? "-"}, client's end ${one?.ended()?.toFixed(0) ?? "-"} ms`;
    one?.socket.destroy();
    return line;
  }));
  lines.forEach(say);
});

// The second listener, which app.close() waits for in onClose. It is bound to the loopback address only.
it("the webhook listener's close", { timeout: 200_000 }, async () => {
  const whole = (length: number, body: string) => ["POST /internal/livekit HTTP/1.1", "Host: x", "Authorization: none",
    "Content-Type: application/webhook+json", `Content-Length: ${length}`, "", body].join("\r\n");
  const lines = await Promise.all(([["idle, used", [whole(2, "{}")]], ["answered 1 s into the close, then kept", [whole(2, "{"), 1_500, "}"]],
    ["never used", [""]], ["body never finished", [whole(2, "{")]]] as Array<[string, Step[]]>).map(async ([name, steps]) => {
    const app = buildWebhookApp({ pool: db.pool, config: db.config });
    const one = open(await startServer(app, 0), steps);
    await one.ready;
    await pause(500);
    const start = performance.now();
    const result = await Promise.race([app.close().then(() => "closed"), pause(LIMIT_MS).then(() => "STILL OPEN")]);
    const line = `WEBHOOK ${name.padEnd(44)} ${result} after ${((performance.now() - start) / 1_000).toFixed(1)} s, codes ${one.codes()}`;
    one.socket.destroy();
    return line;
  }));
  lines.forEach(say);
});
