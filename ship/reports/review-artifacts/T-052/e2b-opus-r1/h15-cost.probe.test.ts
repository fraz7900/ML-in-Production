// Fresh Opus, round 1 of T-051 H15: what connections make the server keep. Clients live in the same process in both versions,
// so only the difference between "old" and "new" counts.
import { appendFileSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, inject, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const version = inject("version" as never) as string;
const OUT = new URL(`./h15-cost-${version}.txt`, import.meta.url).pathname;
writeFileSync(OUT, "");
const say = (line: string) => appendFileSync(OUT, `${line}\n`);
setFlagsFromString("--expose_gc");
const gc = runInNewContext("gc") as () => void;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const WS = ["Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`];
const text = (path: string, lines: string[] = []) => [`GET ${path} HTTP/1.1`, "Host: x", ...lines, "", ""].join("\r\n");
const held = (app: FastifyInstance) => new Promise<number>((resolve) => app.server.getConnections((_error, count) => resolve(count)));
const heap = async () => { for (let index = 0; index < 4; index += 1) { gc(); await pause(50); } return process.memoryUsage().heapUsed; };

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

const COUNT = 1_000;
const KINDS: Array<[string, string, number]> = [
  ["one plain request each, kept alive", text("/v1/catalog"), 1_500],
  ["a long URL and 12 kB of headers each, kept alive", text(`/v1/catalog?${"q".repeat(2_000)}`, [`X-Long: ${"h".repeat(10_000)}`]), 1_500],
  ["20 plain requests in one packet each", text("/v1/catalog").repeat(20), 3_000],
  ["plain+upgrade in one packet each", text("/v1/catalog") + text("/v1/discovery", WS), 1_500],
  ["an upgrade that is never answered each", text("/v1/test-never", WS), 1_500],
  ["a real websocket each", text("/v1/test-echo", WS), 1_500],
];
it("1,000 connections of each kind", { timeout: 200_000 }, async () => {
  const lines: string[] = [];
  const app = buildApp({ ...db, config: { ...db.config }, log: (line) => { lines.push(line); } });
  app.get("/v1/test-never", () => new Promise(() => undefined));
  app.register(async (scope) => { scope.get("/v1/test-echo", { websocket: true }, () => undefined); });
  const served = new Set<Socket>();
  app.server.on("connection", (socket) => { served.add(socket); socket.once("close", () => served.delete(socket)); });
  const port = await startServer(app, 0);
  for (const [name, bytes, wait] of KINDS) {
    lines.length = 0;
    const before = await heap();
    const clients: Socket[] = [];
    const start = performance.now();
    for (let index = 0; index < COUNT; index += 100) {
      await Promise.all(Array.from({ length: 100 }, () => new Promise<void>((resolve) => {
        const socket = connect({ port, host: "127.0.0.1" }, () => { socket.write(bytes); resolve(); });
        socket.on("error", () => undefined).resume();
        clients.push(socket);
      })));
    }
    await pause(wait);
    const count = await held(app);
    const [first] = served;
    const listeners = first ? first.eventNames().map((event) => `${String(event)}:${first.listenerCount(event)}`).join(" ") : "-";
    const kept = Math.round((await heap() - before) / 1024);
    const timers = process.getActiveResourcesInfo().filter((one) => one === "Timeout").length;
    say(`${name}: held ${count}, heap +${kept} kB (${(kept / COUNT).toFixed(1)} kB each, both sides), ${timers} timers, log lines ${lines.length} ${JSON.stringify([...new Set(lines)].slice(0, 3)).replace(/"duration\\*":[\d.]+/g, "duration")}`);
    say(`   listeners of one: ${listeners}`);
    let gone: number | null = null;
    if (!name.startsWith("one plain") && !name.startsWith("a long") && !name.startsWith("20 plain") && !name.startsWith("a real")) {
      while (await held(app) > 0 && performance.now() - start < 25_000) await pause(100);
      gone = await held(app) === 0 ? Math.round(performance.now() - start) : null;
      say(`   all let go after ${gone ?? "more than 25,000"} ms from the first connection`);
    }
    for (const socket of clients) socket.destroy();
    while (await held(app) > 0) await pause(50);
    await pause(200);
    say(`   heap after all have left: +${Math.round((await heap() - before) / 1024)} kB`);
  }
  await Promise.race([app.close(), pause(10_000)]);
});
