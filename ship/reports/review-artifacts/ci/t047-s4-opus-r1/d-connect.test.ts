// Every new connection to Postgres is answered SLOW ms late (local proxy). Does a suite start with 2.5 s and with 5 s limits?
import net from "node:net";

import { afterAll, beforeAll, expect, it } from "vitest";

import { readConfig } from "./config.js";
import { isolatedDatabase as fiveSeconds } from "./d-test-db.js";
import { isolatedDatabase as asNow } from "./test-db.js";

const SLOW = 3_000;
const real = new URL(readConfig().DATABASE_URL);
const before = process.env.DATABASE_URL;
let silent = false;
const sockets = new Set<net.Socket>();
const proxy = net.createServer((client) => {
  sockets.add(client);
  client.on("error", () => undefined);
  client.pause();
  if (silent) return;
  setTimeout(() => {
    const server = net.connect(Number(real.port || 5432), real.hostname);
    sockets.add(server);
    server.on("error", () => client.destroy());
    client.on("close", () => server.destroy());
    client.pipe(server).pipe(client);
  }, SLOW);
});

beforeAll(async () => {
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", () => resolve()));
  const slow = new URL(real.href);
  slow.hostname = "127.0.0.1";
  slow.port = String((proxy.address() as net.AddressInfo).port);
  process.env.DATABASE_URL = slow.href;
});
afterAll(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "DATABASE_URL");
  else process.env.DATABASE_URL = before;
  for (const socket of sockets) socket.destroy();
  proxy.close();
});

async function start(make: typeof asNow) {
  const started = Date.now();
  const result = await make().then(async (suite) => { await suite.close(); return "started"; },
    (error: Error) => `${error.message} | ${(error.stack ?? "").split("\n").filter(line => line.includes("/src/")).map(line => line.trim().replace(/.*\/src\//, "")).join(" < ")}`);
  console.log(`WAITED ${result} after ${Date.now() - started}`);
  return result;
}

it("each connect 3 s late, limits as now (2.5 s)", async () => { expect(await start(asNow)).toBe("started"); }, 40_000);
it("each connect 3 s late, test-db limits 5 s", async () => { expect(await start(fiveSeconds)).toBe("started"); }, 40_000);
it("Postgres silent, test-db limits 5 s", async () => { silent = true; expect(await start(fiveSeconds)).toBe("started"); }, 40_000);
