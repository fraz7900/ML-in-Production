// Fresh Opus, T-051 H15b: whole requests only, just as many as fill the way back, and a client that never reads. No request is
// left half, so Node's request limit has nothing to end, and no answer finishes, so the keep-alive limit never starts.
import { appendFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, inject, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const version = inject("version" as never) as string;
const OUT = new URL(`./h15b-unread-${version}.txt`, import.meta.url).pathname;
writeFileSync(OUT, "");
const say = (line: string) => appendFileSync(OUT, `${line}\n`);
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const held = (app: FastifyInstance) => new Promise<number>((resolve) => app.server.getConnections((_error, count) => resolve(count)));
const request = "GET /v1/catalog HTTP/1.1\r\nHost: x\r\n\r\n";
const LIMIT_MS = 120_000;

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

it("unread", { timeout: 200_000 }, async () => {
  const lines = await Promise.all([8_000, 9_000, 10_000, 11_000, 12_000, 13_000].map(async (count) => {
    const app = buildApp({ ...db, config: { ...db.config } });
    const port = await startServer(app, 0);
    let served = 0;
    app.server.on("request", () => { served += 1; });
    let kept: { writableLength: number } | undefined;
    app.server.on("connection", (socket) => { kept = socket; });
    const socket = connect({ port, host: "127.0.0.1" }, () => {
      // In small pieces with a pause, so that the server reads each piece before the next.
      void (async () => { for (let sent = 0; sent < count && !socket.destroyed; sent += 100) { socket.write(request.repeat(100)); await pause(20); } })();
    });
    socket.on("error", () => undefined);
    socket.pause();
    const start = performance.now();
    await pause(5_000);
    const waiting = kept?.writableLength;
    while (await held(app) > 0 && performance.now() - start < LIMIT_MS) await pause(200);
    const still = await held(app) > 0;
    const closing = performance.now();
    const closed = await Promise.race([app.close().then(() => "closed"), pause(40_000).then(() => "STILL OPEN")]);
    const line = `x${count}: ${still ? "HELD past" : "let go after"} ${((closing - start) / 1_000).toFixed(1)} s, answered ${served}, waiting in the server after 5 s ${waiting} bytes; close ${closed} after ${((performance.now() - closing) / 1_000).toFixed(1)} s`;
    socket.destroy();
    return line;
  }));
  lines.forEach(say);
});
