// Question 3 (F-T-051-326): sign-ins to /v1/events at every moment of a stop, with the app's own pools as in production.
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";

import { RegisterResponse } from "@yaarian/shared";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { isolatedDatabase } from "@src/test-db.js";

const OUT = new URL("../logs/stop.txt", import.meta.url).pathname;
const say = (line: string) => appendFileSync(OUT, `[${process.env.OLD || "new"}] ${line}\n`);
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let token = "";
beforeAll(async () => {
  suite = await isolatedDatabase();
  RateLimiter.prototype.check = async () => undefined;
  const app = buildApp(suite);
  const made = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
    handle: "stop_probe", clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
  token = RegisterResponse.parse(made.json()).sessionToken;
  await app.close();
});
afterAll(async () => { await suite?.close(); });

async function round(offsets: number[], stopAt: number, hold: number) {
  const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, maintenance: true });
  const port = await startServer(app, 0);
  const sockets: WebSocket[] = [];
  let opened = 0;
  const from = performance.now();
  // A lock on the session row makes the first look of a sign-in wait; `hold` ms in all.
  const holder = hold ? new Pool({ connectionString: suite.config.DATABASE_URL, max: 1 }) : undefined;
  const lock = holder && (async () => {
    const client = await holder.connect();
    await client.query("BEGIN; LOCK TABLE sessions IN ACCESS EXCLUSIVE MODE");
    await pause(hold);
    await client.query("COMMIT"); client.release();
  })();
  const asks = offsets.map(async (at) => {
    await pause(at);
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", token]);
    sockets.push(socket);
    socket.onerror = () => undefined;
    socket.onopen = () => { opened += 1; };
  });
  await pause(Math.max(0, stopAt - (performance.now() - from)));
  const began = performance.now();
  const ended = await Promise.race([app.close().then(() => Math.round(performance.now() - began)), pause(8_000, -1)]);
  await Promise.all(asks);
  await lock;
  await holder?.end();
  await pause(20);
  for (const socket of sockets) socket.close();
  const left = (await suite.pool.query("SELECT count(*)::int AS left FROM pg_stat_activity WHERE datname = current_database() AND application_name LIKE 'yaarian\\_%'")).rows[0].left as number;
  return { ended, opened, left };
}

it("lets go of everything, whenever the stop comes", { timeout: 230_000 }, async () => {
  const results: Array<{ stopAt: number; ended: number; opened: number; left: number }> = [];
  const until = performance.now() + 40_000;
  for (let index = 0; index < 150 && performance.now() < until; index += 1) {
    const stopAt = (index % 50) * 0.7;
    const offsets = Array.from({ length: 6 }, (_x, one) => one * 5 + (index % 3));
    const result = await round(offsets, stopAt, 0);
    results.push({ stopAt, ...result });
    if (result.ended < 0) break;
  }
  const hung = results.filter((one) => one.ended < 0); // a lease that is kept makes the pool end wait for good
  say(`${results.length} stops, slowest ${Math.max(...results.map((one) => one.ended))} ms, sockets opened ${results.reduce((sum, one) => sum + one.opened, 0)}, hung or left ${hung.length} ${JSON.stringify(hung.slice(0, 3))}`);
  if (!process.env.OLD) expect(hung).toEqual([]);
});

it("lets go also while the first look waits on the database", { timeout: 200_000 }, async () => {
  const results = [];
  for (const stopAt of [10, 50, 200, 600, 990, 1_005]) {
    const result = { stopAt, ...await round([0, 1, 2, 5], stopAt, 1_000) };
    results.push(result);
    if (result.ended < 0) break;
  }
  say(`with a lock on the sessions for a second: ${JSON.stringify(results)}`);
  if (!process.env.OLD) expect(results.filter((one) => one.ended < 0)).toEqual([]);
});
