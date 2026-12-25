// Fresh Opus, round 1 of T-051 H15 (aecfa7a5). Raw sockets that never close their side, each against its own server, with Node's
// and Fastify's own limits left as in production. It records only: codes, the time until the server holds nothing, and the
// time app.close() takes. "old" is app.ts of 7d86b119.
import { appendFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, inject, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const version = inject("version" as never) as string;
const OUT = new URL(`./h15-raw-${version}.txt`, import.meta.url).pathname;
writeFileSync(OUT, "");
const say = (line: string) => appendFileSync(OUT, `${line}\n`);
const LIMIT_MS = 80_000;
const CLOSE_LIMIT_MS = 15_000;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const WS = ["Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`];
const text = (path: string, lines: string[] = [], method = "GET", http = "1.1") => [`${method} ${path} HTTP/${http}`, "Host: x", ...lines, "", ""].join("\r\n");
const plain = text("/v1/catalog");
const wants = text("/v1/discovery", WS);
const echo = text("/v1/test-echo", WS);
const expectFoo = text("/v1/catalog", ["Expect: foo"]);
const held = (app: FastifyInstance) => new Promise<number>((resolve) => app.server.getConnections((_error, count) => resolve(count)));

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

async function server(prepare?: (app: FastifyInstance) => void) {
  const app = buildApp({ ...db, config: { ...db.config } });
  app.get("/v1/test-slow", async () => { await pause(3_000); return "slow"; });
  app.get("/v1/test-never", () => new Promise(() => undefined));
  app.get("/v1/test-big", async () => "x".repeat(32 * 1024 * 1024));
  app.register(async (scope) => {
    scope.get("/v1/test-echo", { websocket: true }, (socket) => { socket.on("message", (data) => socket.send(String(data))); });
  });
  prepare?.(app);
  return { app, port: await startServer(app, 0) };
}
type Step = string | number;
function raw(port: number, steps: Step[], reads = true) {
  const start = performance.now();
  let answer = "";
  let ended: number | undefined;
  const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true });
  socket.on("error", () => undefined).on("close", () => { ended ??= Math.round(performance.now() - start); })
    .on("end", () => { ended ??= Math.round(performance.now() - start); });
  if (reads) socket.on("data", (chunk) => { if (answer.length < 200_000) answer += chunk.toString("latin1"); }); else socket.pause();
  const sent = (async () => {
    await new Promise((resolve) => socket.once("connect", resolve));
    for (const step of steps) if (typeof step === "number") await pause(step); else if (!socket.destroyed) socket.write(step);
  })();
  return { socket, sent, codes: () => answer.match(/HTTP\/1\.1 \d+/g)?.map((one) => one.slice(9)).join(",") ?? "none", ended: () => ended };
}
async function letGo(app: FastifyInstance, limit: number) {
  const start = performance.now();
  while (await held(app) > 0) {
    if (performance.now() - start > limit) return null;
    await pause(50);
  }
  return Math.round(performance.now() - start);
}
async function stop(app: FastifyInstance) {
  const start = performance.now();
  return Promise.race([app.close().then(() => `${Math.round(performance.now() - start)} ms`), pause(CLOSE_LIMIT_MS).then(() => "STILL OPEN")]);
}

const CASES: Array<[string, Step[], boolean?]> = [
  ["plain alone (ordinary keep-alive)", [plain]],
  ["upgrade alone, refused", [wants]],
  ["plain+upgrade", [plain + wants]],
  ["upgrade+plain", [wants + plain]],
  ["upgrade+upgrade", [wants + wants]],
  ["plain+upgrade+plain", [plain + wants + plain]],
  ["plain x100+upgrade", [plain.repeat(100) + wants]],
  ["plain, 300 ms, upgrade", [plain, 300, wants]],
  ["plain, 300 ms, plain+upgrade", [plain, 300, plain + wants]],
  ["slow+upgrade", [text("/v1/test-slow") + wants]],
  ["slow, 500 ms, upgrade", [text("/v1/test-slow"), 500, wants]],
  ["never+upgrade", [text("/v1/test-never") + wants]],
  ["big answer unread, 500 ms, upgrade", [text("/v1/test-big"), 500, wants], false],
  ["big answer unread+upgrade", [text("/v1/test-big") + wants], false],
  ["Expect: foo alone", [expectFoo]],
  ["Expect: foo+upgrade", [expectFoo + wants]],
  ["plain, 300 ms, Expect: foo+upgrade", [plain, 300, expectFoo + wants]],
  ["Expect: foo, 300 ms, upgrade", [expectFoo, 300, wants]],
  ["Expect: foo+real websocket", [expectFoo + echo]],
  ["upgrade with Expect: foo", [text("/v1/discovery", [...WS, "Expect: foo"])]],
  ["upgrade with Expect: 100-continue", [text("/v1/discovery", [...WS, "Expect: 100-continue"])]],
  ["100-continue POST, no body+upgrade", [text("/v1/blocks", ["Expect: 100-continue", "Content-Length: 0"], "POST") + wants]],
  ["whole POST+upgrade", [`${text("/v1/blocks", ["Content-Type: application/json", "Content-Length: 2"], "POST")}{}${wants}`]],
  ["POST, body in halves, then upgrade", [`${text("/v1/accounts", ["Content-Type: application/json", "Content-Length: 2"], "POST")}{`, 1_000, `}${wants}`]],
  ["POST, body never finished", [`${text("/v1/accounts", ["Content-Type: application/json", "Content-Length: 100"], "POST")}{`]],
  ["upgrade that is a POST with a body never finished", [`${text("/v1/accounts", [...WS, "Content-Type: application/json", "Content-Length: 100"], "POST")}{`]],
  ["404+upgrade", [text("/v1/nothing") + wants]],
  ["bad URL+upgrade", [text("/v1/%") + wants]],
  ["OPTIONS *+upgrade", [text("*", [], "OPTIONS") + wants]],
  ["HEAD+upgrade", [text("/v1/catalog", [], "HEAD") + wants]],
  ["no Host+upgrade", [`GET /v1/catalog HTTP/1.1\r\n\r\n${wants}`]],
  ["Connection: close+upgrade", [text("/v1/catalog", ["Connection: close"]) + wants]],
  ["HTTP/1.0+upgrade", [text("/v1/catalog", [], "GET", "1.0") + wants]],
  ["HTTP/1.0 keep-alive+upgrade", [text("/v1/catalog", ["Connection: keep-alive"], "GET", "1.0") + wants]],
  ["HTTP/1.0 upgrade", [text("/v1/discovery", WS, "GET", "1.0")]],
  ["CONNECT", [text("x:443", [], "CONNECT")]],
  ["plain+CONNECT", [plain + text("x:443", [], "CONNECT")]],
  ["h2c+plain", [text("/v1/catalog", ["Connection: Upgrade", "Upgrade: h2c"]) + plain]],
  ["plain+h2c", [plain + text("/v1/catalog", ["Connection: Upgrade", "Upgrade: h2c"])]],
  ["Upgrade without Connection, then upgrade", [text("/v1/catalog", ["Upgrade: websocket"]) + wants]],
  ["upgrade without a key", [text("/v1/test-echo", WS.slice(0, 3))]],
  ["half headers", ["GET /v1/catalog HTTP/1.1\r\nHost: x\r\n"]],
  ["plain+half an upgrade", [plain + wants.slice(0, -2)]],
  ["plain+garbage", [`${plain}\u0001\u0002garbage\r\n\r\n`]],
  ["nothing sent", []],
  ["never upgrade, a byte each second", [text("/v1/test-never", WS), ...Array.from({ length: 60 }, () => [1_000, "x"] as Step[]).flat()]],
  ["real websocket, left open", [echo]],
];

// All side by side: the run takes as long as its slowest case.
it("how long each kind is held", { timeout: 200_000 }, async () => {
  const lines = await Promise.all(CASES.map(async ([name, steps, reads]) => {
    const { app, port } = await server();
    const one = raw(port, steps, reads);
    await one.sent.then(() => undefined);
    const start = performance.now();
    await pause(300);
    const free = await letGo(app, name.startsWith("never upgrade") ? 5_000 : LIMIT_MS);
    const time = free === null ? `HELD past ${LIMIT_MS / 1_000} s` : `${((performance.now() - start) / 1_000).toFixed(1)} s`;
    const closed = await stop(app);
    one.socket.destroy();
    return `${name.padEnd(52)} codes ${one.codes().slice(0, 40).padEnd(16)} let go ${time.padEnd(16)} client saw the end ${one.ended() ?? "-"} | close ${closed}`;
  }));
  lines.forEach(say);
});

// The close itself: an upgrade that arrives before, between and after the plugin's own preClose.
const LATE: Array<[string, Step[], Step[], ("before" | "after" | "busy")]> = (["before", "after", "busy"] as const).flatMap((when) => [
  ["fresh connection, upgrade", [], [wants], when],
  ["fresh connection, plain", [], [plain], when],
  ["fresh connection, plain+upgrade", [], [plain + wants], when],
  ["fresh connection, real websocket", [], [echo], when],
  ["fresh connection, Expect: foo+upgrade", [], [expectFoo + wants], when],
  ["half an upgrade, then the rest", [wants.slice(0, -2)], ["\r\n"], when],
  ["used connection, upgrade", [plain], [wants], when],
  ["slow in flight, then upgrade", [text("/v1/test-slow")], [wants], when],
  ["real websocket open", [echo], [], when],
] as Array<[string, Step[], Step[], "before" | "after" | "busy"]>);
it("upgrades while the server closes", { timeout: 100_000 }, async () => {
  const lines = await Promise.all(LATE.map(async ([name, first, then, when]) => {
    // before: a pause ahead of the plugin's preClose. after: one behind it. busy: no pause, another request is still answered.
    const { app, port } = await server((made) => {
      if (when === "before") made.addHook("preClose", async () => pause(1_500));
      if (when === "after") made.register(async (scope) => { scope.addHook("preClose", async () => pause(1_500)); });
    });
    const busy = when === "busy" ? raw(port, [text("/v1/test-slow")]) : undefined;
    const one = raw(port, first);
    await one.sent;
    await pause(300);
    const listeners = app.server.listenerCount("upgrade");
    const start = performance.now();
    const closed = stop(app);
    await pause(700);
    const left = app.server.listenerCount("upgrade");
    const alive = !one.socket.destroyed && one.ended() === undefined;
    if (alive) for (const step of then) one.socket.write(step as string);
    const result = await closed;
    const line = `${when.padEnd(7)}${name.padEnd(42)} upgrade listeners ${listeners}->${left} sent ${alive} codes ${one.codes().padEnd(10)} end after ${one.ended() ?? "-"} | close ${result} (${Math.round(performance.now() - start)})`;
    one.socket.destroy();
    busy?.socket.destroy();
    return line;
  }));
  lines.forEach((line) => say(`CLOSE ${line}`));
});

function frame(message: string) {
  const mask = Buffer.from([1, 2, 3, 4]);
  const body = Buffer.from(message).map((byte, index) => byte ^ mask[index % 4]!);
  return Buffer.concat([Buffer.from([0x81, 0x80 | body.length]), mask, body]);
}
// A client that opens its WebSocket in the very moment the last byte of the answer before is there.
it("an ordinary client's websocket right after an answer", { timeout: 100_000 }, async () => {
  const sizes = [10, 70_000, 1_000_000, 6_000_000];
  const { app, port } = await server((made) => {
    for (const size of sizes) {
      made.get(`/v1/test-size-${size}`, async () => "x".repeat(size));
      made.get(`/v1/test-chunked-${size}`, async (_request, reply) => {
        const { Readable } = await import("node:stream");
        return reply.send(Readable.from((function* () { for (let left = size; left > 0; left -= 50_000) yield "x".repeat(Math.min(left, 50_000)); })()));
      });
    }
  });
  const once = (path: string, chunked: boolean) => new Promise<string>((resolve) => {
    let got = Buffer.alloc(0);
    let length = -1;
    let asked = false;
    const socket = connect({ port, host: "127.0.0.1" }, () => socket.write(text(path)));
    const done = (result: string) => { resolve(result); socket.destroy(); };
    const timer = setTimeout(() => done("no echo in 8 s"), 8_000);
    socket.on("error", (error: NodeJS.ErrnoException) => done(`error ${error.code}`)).on("close", () => { clearTimeout(timer); done("cut"); });
    socket.on("data", (chunk) => {
      if (asked) { if (chunk.includes("hello")) { clearTimeout(timer); done("echo"); } return; }
      got = got.length < 1_000 ? Buffer.concat([got, chunk]) : got;
      length = length < 0 ? chunk.length : length + chunk.length;
      const head = got.indexOf("\r\n\r\n");
      const total = chunked ? undefined : Number(/content-length: (\d+)/i.exec(got.toString("latin1"))?.[1]);
      const complete = chunked ? chunk.subarray(-5).toString() === "0\r\n\r\n" : length >= head + 4 + total!;
      if (complete) { asked = true; socket.write(Buffer.concat([Buffer.from(echo), frame("hello")])); }
    });
  });
  for (const size of sizes) {
    for (const chunked of [false, true]) {
      const count: Record<string, number> = {};
      const rounds = size > 500_000 ? 40 : 400;
      for (let index = 0; index < rounds; index += 20) {
        for (const result of await Promise.all(Array.from({ length: 20 }, () => once(`/v1/test-${chunked ? "chunked" : "size"}-${size}`, chunked)))) count[result] = (count[result] ?? 0) + 1;
      }
      say(`REUSED ${size} bytes${chunked ? " in chunks" : ""}: ${JSON.stringify(count)}`);
    }
  }
  await stop(app);
});
