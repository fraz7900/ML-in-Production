// Fresh Opus, T-051 H15b: follow-ups. Records only.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { connect, type AddressInfo } from "node:net";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, inject, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const version = inject("version" as never) as string;
const OUT = new URL(`./h15b-more-${version}.txt`, import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
writeFileSync(OUT, "");
const say = (line: string) => appendFileSync(OUT, `${line}\n`);
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const held = (app: FastifyInstance) => new Promise<number>((resolve) => app.server.getConnections((_error, count) => resolve(count)));
const WS = ["Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`];
const get = (path: string, lines: string[] = []) => [`GET ${path} HTTP/1.1`, "Host: x", ...lines, "", ""].join("\r\n");
/** A request of exactly `size` bytes, so that no chunk that the server reads ends in the middle of one. */
const padded = (path: string, size: number) => {
  const bare = get(path, ["X: "]);
  return get(path, [`X: ${"p".repeat(size - bare.length)}`]);
};

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

function open(port: number, bytes: string, reads = true) {
  let answer = "";
  let total = 0;
  const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true }, () => { if (bytes) socket.write(bytes, "latin1"); });
  socket.on("error", () => undefined);
  if (reads) socket.on("data", (chunk) => { total += chunk.length; if (answer.length < 100_000) answer += chunk.toString("latin1"); }); else socket.pause();
  return { socket, bytes: () => total, answer: () => answer, codes: () => answer.match(/HTTP\/1\.1 \d+/g)?.map((one) => one.slice(9)).join(",") ?? "none" };
}

it("whole requests whose answers nobody reads", { timeout: 200_000 }, async () => {
  const lines = await Promise.all(([["catalog, 128 bytes each, x40,000", padded("/v1/catalog", 128).repeat(40_000)],
    ["catalog, 1,024 bytes each, x8,000", padded("/v1/catalog", 1_024).repeat(8_000)],
    ["health, 128 bytes each, x40,000", padded("/health", 128).repeat(40_000)],
    ["bad URL, 128 bytes each, x60,000", padded("/v1/%", 128).repeat(60_000)]] as const).map(async ([name, bytes]) => {
    const app = buildApp({ ...db, config: { ...db.config } });
    const port = await startServer(app, 0);
    let served = 0;
    app.server.on("request", () => { served += 1; });
    const one = open(port, bytes, false);
    const start = performance.now();
    await pause(500);
    while (await held(app) > 0 && performance.now() - start < 150_000) await pause(200);
    const line = `UNREAD ${name}: ${await held(app) > 0 ? "HELD past" : "let go after"} ${((performance.now() - start) / 1_000).toFixed(1)} s, ${served} answered, the client had sent ${one.socket.bytesWritten} of ${bytes.length}`;
    one.socket.destroy();
    await Promise.race([app.close(), pause(3_000)]);
    return line;
  }));
  lines.forEach(say);
});

it("the close: more kinds", { timeout: 100_000 }, async () => {
  const make = () => {
    const app = buildApp({ ...db, config: { ...db.config } });
    app.get("/v1/test-slow", async () => { await pause(3_000); return "slow"; });
    app.get("/v1/test-big", async () => "x".repeat(32 * 1024 * 1024));
    app.register(async (scope) => { scope.get("/v1/test-echo", { websocket: true }, () => undefined); });
    return app;
  };
  const stopped = async (app: FastifyInstance) => {
    const start = performance.now();
    const result = await Promise.race([app.close().then(() => "closed"), pause(80_000).then(() => "STILL OPEN")]);
    const took = ((performance.now() - start) / 1_000).toFixed(1);
    await pause(300);
    return `${result} after ${took} s`;
  };
  await Promise.all([
    (async () => {
      const app = make();
      const one = open(await startServer(app, 0), get("/v1/test-slow"));
      await pause(300);
      const closed = stopped(app);
      await pause(300);
      one.socket.write(get("/v1/discovery", WS));
      say(`MORE slow under way, an upgrade behind it: ${await closed}, client got ${one.codes()}`);
      one.socket.destroy();
    })(),
    (async () => {
      const app = make();
      const one = open(await startServer(app, 0), get("/v1/test-big"), false);
      // A slow reader: about 1.3 MB/s, so that the whole answer needs about 25 s.
      one.socket.on("data", () => { one.socket.pause(); setTimeout(() => one.socket.resume(), 50); });
      let got = 0;
      one.socket.on("data", (chunk) => { got += chunk.length; });
      one.socket.resume();
      await pause(1_000);
      const result = await stopped(app);
      await pause(8_000);
      say(`MORE a 32 MB answer being read slowly when the close begins: ${result}, client got ${got} bytes in the end`);
      one.socket.destroy();
    })(),
    (async () => {
      const app = make();
      const one = open(await startServer(app, 0), get("/v1/test-echo", WS));
      const timer = setInterval(() => { if (!one.socket.destroyed) one.socket.write(Buffer.from([0x81, 0x81, 1, 2, 3, 4, 0x60])); }, 500);
      await pause(500);
      say(`MORE a websocket that goes on sending: ${await stopped(app)}, ${one.codes()}`);
      clearInterval(timer);
      one.socket.destroy();
    })(),
    (async () => {
      const app = buildApp({ ...db, config: { ...db.config, LIVEKIT_WEBHOOK_ENABLED: true, LIVEKIT_WEBHOOK_PORT: 0 } });
      await startServer(app, 0);
      const hook = (app.webhookAddress() as AddressInfo).port;
      const one = open(hook, "");
      await pause(300);
      say(`MORE whole app, one unused connection at the webhook listener: ${await stopped(app)}`);
      one.socket.destroy();
    })(),
  ]);
});

it.runIf(version === "new")("the real process and a phone that is gone", { timeout: 100_000 }, async () => {
  const port = 38_421;
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: BACKEND, stdio: ["ignore", "ignore", "pipe"],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL, REDIS_URL: db.config.REDIS_URL, PORT: String(port) } });
  const gone = new Promise<string>((resolve) => child.once("exit", (code, signal) => resolve(`exit ${code ?? signal}`)));
  try {
    for (let index = 0; index < 100; index += 1) {
      if (await fetch(`http://127.0.0.1:${port}/health`).then((response) => response.ok, () => false)) break;
      await pause(200);
    }
    const reply = await fetch(`http://127.0.0.1:${port}/v1/accounts`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ installId: randomUUID(), handle: "h15b_gone", clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true }) });
    const { sessionToken } = await reply.json() as { sessionToken?: string };
    const one = open(port, get("/v1/events", [...WS, `Sec-WebSocket-Protocol: yaarian.v1, ${sessionToken}`]));
    await pause(1_500);
    const start = performance.now();
    child.kill("SIGTERM");
    const result = await Promise.race([gone, pause(80_000).then(() => "STILL RUNNING")]);
    say(`PROCESS registration ${reply.status}, events socket ${one.codes()}, silent: ${result} after ${((performance.now() - start) / 1_000).toFixed(1)} s`);
    one.socket.destroy();
  } finally {
    child.kill("SIGKILL");
  }
});
