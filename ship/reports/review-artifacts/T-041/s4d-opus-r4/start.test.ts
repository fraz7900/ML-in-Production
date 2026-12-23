// T-041 S4d config, Opus review round 4: a close at every moment of the start. The real app and Fastify; the pool is a
// stand-in, Redis is either answered by hand or a real TCP server that accepts and stays silent.
import { createServer, type Server, type Socket } from "node:net";

import { Redis } from "../../projects/yaarian/node_modules/ioredis/built/index.js";
import { afterEach, describe, expect, it, vi } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";
import * as era from "../../projects/yaarian/services/backend/src/consent/era.js";
import * as database from "../../projects/yaarian/services/backend/src/db.js";
import * as loop from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";

const turn = () => new Promise<void>((resolve) => { setImmediate(resolve); });
const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

describe("a close at every moment of the start", () => {
  const undo: Array<() => unknown> = [];
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const step of undo.splice(0)) await step();
  });

  const setup = ({ redisUrl, hangs = false }: { redisUrl?: string; hangs?: boolean } = {}) => {
    const counts = { reads: 0, asked: 0 };
    if (!hangs) {
      vi.spyOn(database, "migrate").mockResolvedValue(undefined as never);
      vi.spyOn(era, "enforceEraBarrier").mockResolvedValue({ era: 1, reset: false } as never);
    }
    const never = new Promise<never>(() => undefined);
    const pool = { on() {}, end: async () => undefined,
      connect: async () => (hangs ? never : { on() {}, release() {}, query: async () => ({ rows: [] }) }),
      query: async (sql: string) => {
        if (hangs) return never;
        if (!String(sql).startsWith("SELECT id, room_sid FROM calls")) return { rows: [] };
        counts.reads += 1;
        return { rows: [{ id: "call", room_sid: "r" }] };
      } };
    const media = { rooms: async () => { counts.asked += 1; return []; }, participants: async () => { counts.asked += 1; return []; } };
    const config = readConfig({ DEPLOY_ENV: "test", CALL_OCCUPANCY_ENABLED: "true", ...(redisUrl ? { REDIS_URL: redisUrl } : {}) });
    const app = buildApp({ pool: pool as never, media: media as never, maintenance: true, config });
    return { app, counts };
  };

  it("close() after 0 to 60 event-loop turns, Redis answering after 0 to 20: nothing is read or asked", async () => {
    let started = 0;
    let startedThenClosed = 0;
    for (const answersAfter of [0, 1, 5, 20]) {
      for (let closesAfter = 0; closesAfter <= 60; closesAfter += 1) {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        vi.spyOn(Redis.prototype, "ping").mockImplementation((async () => {
          for (let index = 0; index < answersAfter; index += 1) await turn();
          return "PONG";
        }) as never);
        const intervals = vi.spyOn(globalThis, "setInterval");
        const { app, counts } = setup();
        const ready = Promise.resolve(app.ready()).catch(() => undefined);
        for (let index = 0; index < closesAfter; index += 1) await turn();
        await app.close();
        await ready;
        const loops = intervals.mock.calls.filter(([, ms]) => ms === loop.OCCUPANCY_INTERVAL_MS).length;
        started += loops;
        await vi.advanceTimersByTimeAsync(12_000);
        expect({ answersAfter, closesAfter, ...counts }).toEqual({ answersAfter, closesAfter, reads: 0, asked: 0 });
        if (loops) startedThenClosed += 1;
        vi.restoreAllMocks();
        vi.useRealTimers();
      }
    }
    console.log(`244 orders; in ${startedThenClosed} the loop was started (${started} timers) and stopped before its first pass`);
    expect(startedThenClosed).toBeGreaterThan(0);
  }, 60_000);

  it("the loop does run when nobody closes (control)", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.spyOn(Redis.prototype, "ping").mockResolvedValue("PONG" as never);
    const { app, counts } = setup();
    await app.ready();
    await vi.advanceTimersByTimeAsync(3_000);
    await turn();
    expect(counts).toEqual({ reads: 1, asked: 2 });
    await app.close();
  }, 20_000);

  const silentRedis = async (): Promise<string> => {
    const sockets: Socket[] = [];
    const server: Server = createServer((socket) => { sockets.push(socket); socket.on("error", () => undefined); });
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
    undo.push(() => { for (const socket of sockets) socket.destroy(); server.close(); });
    return `redis://127.0.0.1:${(server.address() as { port: number }).port}`;
  };

  it.each([0, 5, 200, 1_000, 1_490, 1_600])("Redis accepts and stays silent, close() after %i ms: it settles, nothing is asked", async (ms) => {
    const { app, counts } = setup({ redisUrl: await silentRedis() });
    const from = performance.now();
    const ready = Promise.resolve(app.ready()).then(() => "ready", (error: Error) => error.message);
    await pause(ms);
    const closed = await app.close().then(() => "closed", (error: Error) => `rejected ${error.message}`);
    console.log(`silent Redis, close after ${ms} ms: ${closed} at ${Math.round(performance.now() - from)} ms; ready: ${await ready}`);
    await pause(3_300);
    expect(counts).toEqual({ reads: 0, asked: 0 });
  }, 30_000);

  it("the database hangs during the start, close() after 100 ms: what close does, and nothing is asked", async () => {
    vi.spyOn(Redis.prototype, "ping").mockResolvedValue("PONG" as never);
    const { app, counts } = setup({ hangs: true });
    const from = performance.now();
    const ready = Promise.resolve(app.ready()).then(() => "ready", (error: Error) => error.message.split("\n")[0]);
    await pause(100);
    const closed = await Promise.race([app.close().then(() => "closed", (error: Error) => `rejected ${error.message.split("\n")[0]}`),
      pause(25_000).then(() => "STILL OPEN after 25 s")]);
    console.log(`hanging database: ${closed} at ${Math.round(performance.now() - from)} ms; ready: ${await Promise.race([ready, pause(10).then(() => "pending")])}`);
    await pause(3_300);
    expect(counts).toEqual({ reads: 0, asked: 0 });
  }, 40_000);
});
