// Fresh Opus, T-051 H15b: what a stranger can still hold, with no upgrade in it, and what an ordinary slow client gets.
// Production limits. Records only.
import { appendFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, inject, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const version = inject("version" as never) as string;
const OUT = new URL(`./h15b-holds-${version}.txt`, import.meta.url).pathname;
writeFileSync(OUT, "");
const say = (line: string) => appendFileSync(OUT, `${line}\n`);
const LIMIT_MS = 95_000;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const held = (app: FastifyInstance) => new Promise<number>((resolve) => app.server.getConnections((_error, count) => resolve(count)));
const get = (path: string, lines: string[] = []) => [`GET ${path} HTTP/1.1`, "Host: x", ...lines, "", ""].join("\r\n");
const post = (path: string, length: number, body: string, lines: string[] = []) =>
  [`POST ${path} HTTP/1.1`, "Host: x", "Content-Type: application/json", `Content-Length: ${length}`, ...lines, "", body].join("\r\n");
const trickle = (first: string, piece: string, every: number, times: number): Step[] =>
  [first, ...Array.from({ length: times }, () => [every, piece] as Step[]).flat()];
type Step = string | number;

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

const CASES: Array<[string, Step[], boolean?]> = [
  ["nothing sent", []],
  ["half headers", ["GET /v1/catalog HTTP/1.1\r\nHost: x\r\n"]],
  ["headers, a byte each second", trickle("GET /v1/catalog HTTP/1.1\r\nX-A: ", "a", 1_000, 90)],
  ["body never finished", [post("/v1/accounts", 100, "{")]],
  ["body never finished, refused early (401)", [post("/v1/blocks", 100, "{")]],
  ["body never finished, 404", [post("/v1/nothing", 100, "{")]],
  ["body, a byte each second", trickle(post("/v1/accounts", 1_000, "{"), " ", 1_000, 90)],
  ["chunked body, a chunk each second", trickle("POST /v1/accounts HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n", "1\r\n \r\n", 1_000, 90)],
  ["100-continue, body never sent", [post("/v1/accounts", 100, "", ["Expect: 100-continue"])]],
  ["unknown Expect, body never finished", [post("/v1/accounts", 100, "{", ["Expect: foo"])]],
  ["unknown Expect, whole body, then plain", [post("/v1/accounts", 5, "GET /", ["Expect: foo"]) + get("/v1/catalog")]],
  ["unknown Expect, chunked body, then plain", ["POST /v1/accounts HTTP/1.1\r\nHost: x\r\nExpect: foo\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nGET /\r\n0\r\n\r\n" + get("/v1/catalog")]],
  ["unknown Expect with 1 MB of body, then plain", [post("/v1/accounts", 1_000_000, "x".repeat(1_000_000), ["Expect: foo"]) + get("/v1/catalog")]],
  ["unknown Expect x3 in one packet", [get("/v1/catalog", ["Expect: foo"]).repeat(3)]],
  ["unknown Expect, HTTP/1.0", ["GET /v1/catalog HTTP/1.0\r\nExpect: foo\r\n\r\n"]],
  ["unknown Expect behind a slow request", [get("/v1/test-slow") + get("/v1/catalog", ["Expect: foo"])]],
  ["plain alone", [get("/v1/catalog")]],
  ["plain, then half headers after 2 s", [get("/v1/catalog"), 2_000, "GET /"]],
  ["never answered", [get("/v1/test-never")]],
  ["never answered + a body never finished", [get("/v1/test-never") + post("/v1/accounts", 100, "{")]],
  ["answer of 32 MB never read", [get("/v1/test-big")], false],
  ["catalog x5,000 in one go, never read", [get("/v1/catalog").repeat(5_000)], false],
  ["catalog x20,000 in one go, never read", [get("/v1/catalog").repeat(20_000)], false],
  ["catalog x20,000 in one go, read", [get("/v1/catalog").repeat(20_000)]],
  ["bad request x20,000 in one go, never read", [get("/v1/%").repeat(20_000)], false],
  ["HTTP/2 preface", ["PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n"]],
  ["TLS hello", ["\u0016\u0003\u0001\u0002"]],
  // What an ordinary client could meet.
  ["ORDINARY 12 kB body over 24 s", trickle(post("/v1/accounts", 12_000, "{" + " ".repeat(1_999)), " ".repeat(1_000), 2_400, 10)],
  ["ORDINARY handler that answers after 40 s", [post("/v1/test-late", 2, "{}")]],
  ["ORDINARY handler that waits 40 s before the body is read", [post("/v1/test-late-body", 200_000, `"${"x".repeat(199_998)}"`)]],
  ["ORDINARY 12 requests, 4 s apart", trickle(get("/v1/catalog"), get("/v1/catalog"), 4_000, 11)],
  ["ORDINARY websocket, silent 45 s", [get("/v1/test-echo", ["Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`])]],
];

it("holds", { timeout: 200_000 }, async () => {
  const lines = await Promise.all(CASES.map(async ([name, steps, reads = true]) => {
    const logs: string[] = [];
    const app = buildApp({ ...db, config: { ...db.config }, log: (line) => { logs.push(line.trim()); } });
    app.get("/v1/test-never", () => new Promise(() => undefined));
    app.get("/v1/test-slow", async () => { await pause(2_000); return "slow"; });
    app.get("/v1/test-big", async () => "x".repeat(32 * 1024 * 1024));
    app.post("/v1/test-late", async () => { await pause(40_000); return "late"; });
    app.post("/v1/test-late-body", { preParsing: async () => { await pause(40_000); } }, async () => "late");
    app.register(async (scope) => { scope.get("/v1/test-echo", { websocket: true }, () => undefined); });
    const port = await startServer(app, 0);
    let answer = "";
    let bytes = 0;
    const start = performance.now();
    const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true });
    socket.on("error", () => undefined);
    if (reads) socket.on("data", (chunk) => { bytes += chunk.length; if (answer.length < 50_000) answer += chunk.toString("latin1"); });
    else socket.pause();
    await new Promise((resolve) => socket.once("connect", resolve));
    const sending = (async () => { for (const step of steps) if (typeof step === "number") await pause(step); else if (!socket.destroyed) socket.write(step, "latin1"); })();
    await pause(300);
    let peak = 0;
    let time = "";
    while (await held(app) > 0) {
      const now = performance.now() - start;
      if (now > LIMIT_MS) { time = `HELD past ${LIMIT_MS / 1_000} s`; break; }
      peak = Math.max(peak, socket.bytesWritten);
      await pause(100);
    }
    time ||= `${((performance.now() - start) / 1_000).toFixed(1)} s`;
    const codes = answer.match(/HTTP\/1\.1 \d+/g)?.map((one) => one.slice(9)) ?? [];
    socket.destroy();
    await sending;
    const closeStart = performance.now();
    await Promise.race([app.close(), pause(3_000)]);
    return `${name.padEnd(58)} let go ${time.padEnd(17)} codes ${codes.slice(0, 6).join(",") || "none"}${codes.length > 6 ? ` ... (${codes.length})` : ""} bytes ${bytes} close ${Math.round(performance.now() - closeStart)} | log ${logs.length} ${[...new Set(logs)].slice(-1)[0]?.slice(0, 160) ?? ""}`;
  }));
  lines.forEach(say);
});
