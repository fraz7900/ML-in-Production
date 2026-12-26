// Question 6: what a stranger gains if the sign-in limit of the events socket is 30 s instead of 10 s, and what a stop costs.
import { appendFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { setTimeout as pause } from "node:timers/promises";

import { afterAll, beforeAll, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const OUT = new URL("../logs/cost.txt", import.meta.url).pathname;
const say = (line: string) => appendFileSync(OUT, `[${process.env.FAULT ?? "limit 10"}] ${line}\n`);
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { suite = await isolatedDatabase(); });
afterAll(async () => { await suite?.close(); });
const upgrade = "Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n";
const kinds: Record<string, string> = {
  "events without a token": `GET /v1/events HTTP/1.1\r\nHost: x\r\n${upgrade}\r\n`,
  "upgrade whose body never comes": `POST /v1/accounts HTTP/1.1\r\nHost: x\r\n${upgrade}Content-Type: application/json\r\nContent-Length: 100\r\n\r\n`,
  "plain request whose body never comes": "POST /v1/accounts HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n",
};
const COUNT = 300;
const open = (port: number, bytes: string) => new Promise<Socket>((resolve, reject) => {
  const socket = connect({ port, host: "127.0.0.1" }, () => { socket.write(bytes); resolve(socket); });
  socket.once("error", reject);
  socket.resume();
});

it.concurrent.each(Object.entries(kinds))("%s", { timeout: 60_000 }, async (name, bytes) => {
  const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix });
  const port = await startServer(app, 0);
  const from = performance.now();
  const ends: number[] = [];
  const sockets = await Promise.all(Array.from({ length: COUNT }, () => open(port, bytes)));
  const gone = Promise.all(sockets.map((socket) => new Promise<void>((resolve) => {
    socket.on("error", () => undefined).once("close", () => { ends.push(performance.now() - from); resolve(); });
  })));
  await pause(300);
  const asked = performance.now();
  await (await fetch(`http://127.0.0.1:${port}/healthz`)).text();
  const answer = Math.round(performance.now() - asked);
  await Promise.race([gone, pause(35_000)]);
  say(`${name}: ${COUNT} opened, ${ends.length} let go, first after ${Math.round(Math.min(...ends))} ms, last after ${Math.round(Math.max(...ends))} ms; another person's answer meanwhile ${answer} ms`);
  for (const socket of sockets) socket.destroy();
  await app.close();
});

it.concurrent.each(Object.entries(kinds))("a stop with one open: %s", { timeout: 60_000 }, async (name, bytes) => {
  const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix });
  const port = await startServer(app, 0);
  const socket = await open(port, bytes);
  socket.on("error", () => undefined);
  await pause(300);
  const from = performance.now();
  await app.close();
  say(`stop with one "${name}": ${Math.round(performance.now() - from)} ms`);
  socket.destroy();
});
