// Fresh Opus, round 1 of T-051 H15: the long holds that have nothing to do with an upgrade, for the "pre-existing" findings.
import { appendFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const OUT = new URL("./h15-more.txt", import.meta.url).pathname;
writeFileSync(OUT, "");
const say = (line: string) => appendFileSync(OUT, `${line}\n`);
const LIMIT_MS = 100_000;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const held = (app: FastifyInstance) => new Promise<number>((resolve) => app.server.getConnections((_error, count) => resolve(count)));

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

async function server() {
  const app = buildApp({ ...db, config: { ...db.config } });
  app.get("/v1/test-slow", async () => { await pause(1_500); return "slow"; });
  return { app, port: await startServer(app, 0) };
}
const open = (port: number, bytes: string) => {
  let answer = "";
  const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true }, () => { if (bytes) socket.write(bytes); });
  socket.on("error", () => undefined).on("data", (chunk) => { answer += chunk; });
  return { socket, status: () => answer.split("\r\n")[0] };
};

it("long holds", { timeout: 200_000 }, async () => {
  const unfinished = "POST /v1/accounts HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{";
  await Promise.all([
    ...([["a body never finished", unfinished], ["half headers", "GET /v1/catalog HTTP/1.1\r\nHost: x\r\n"], ["nothing sent", ""]] as const).map(async ([name, bytes]) => {
      const { app, port } = await server();
      say(`limits: request ${app.server.requestTimeout} headers ${app.server.headersTimeout} keep-alive ${app.server.keepAliveTimeout} connection ${app.server.timeout}`);
      const one = open(port, bytes);
      await pause(300);
      const start = performance.now();
      while (await held(app) > 0 && performance.now() - start < LIMIT_MS) await pause(100);
      say(`${name}: ${await held(app) > 0 ? "still held" : "let go"} after ${Math.round((performance.now() - start) / 1_000)} s, ${one.status() || "no answer"}`);
      one.socket.destroy();
      await Promise.race([app.close(), pause(3_000)]);
    }),
    // An ordinary client that keeps its connection: its request is under way when the close begins.
    (async () => {
      const { app, port } = await server();
      const one = open(port, "GET /v1/test-slow HTTP/1.1\r\nHost: x\r\n\r\n");
      await pause(300);
      const start = performance.now();
      const result = await Promise.race([app.close().then(() => "closed"), pause(LIMIT_MS).then(() => "still open")]);
      say(`an ordinary request under way when the close begins: ${one.status()}, server ${result} after ${Math.round((performance.now() - start) / 1_000)} s`);
      one.socket.destroy();
    })(),
  ]);
});
