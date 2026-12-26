// J3c, question 6: how long a stop takes with the 30 s limit, against the 60 s that the README names. All cases at once.
import { randomUUID } from "node:crypto";
import { connect } from "node:net";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp, startServer, UPGRADE_LIMIT_MS } from "@src/app.js";
import { Revocations } from "@src/auth/revocations.js";
import { RateLimiter } from "@src/limits.js";
import { isolatedDatabase } from "@src/test-db.js";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let token = "";
beforeAll(async () => {
  RateLimiter.prototype.check = async () => undefined;
  suite = await isolatedDatabase();
  const app = buildApp(suite);
  const made = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(), handle: "stop_probe",
    clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
  token = made.json<{ sessionToken: string }>().sessionToken;
  await app.close();
}, 60_000);
afterAll(async () => { vi.restoreAllMocks(); await suite?.close(); });

const upgrade = (path: string) => `GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n`
  + `Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n`
  + `Sec-WebSocket-Protocol: yaarian.v1, ${token}\r\n\r\n`;

const cases: [string, string, boolean, number][] = process.env.SIZES ? process.env.SIZES.split(",").map((kib) =>
  [`${kib} KiB never read, stop after 0.5 s`, `/v1/test-size?kib=${kib}`, false, 500]) : [
  ["a sign-in that hangs, stop after 0.5 s", "/v1/events", true, 500],
  ["no answer at all, stop after 0.5 s", "/v1/test-never", true, 500],
  ["32 MiB never read, stop after 0.5 s", "/v1/test-long", false, 500],
  ["32 MiB never read, stop after 25 s", "/v1/test-long", false, 25_000],
];
it("stops within the time of the README", async () => {
  vi.spyOn(Revocations.prototype, "listen").mockImplementation(() => new Promise(() => undefined));
  const took = await Promise.all(cases.map(async ([name, path, reads, after]) => {
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix });
    app.get("/v1/test-never", async () => new Promise(() => undefined));
    app.get("/v1/test-long", async () => "x".repeat(32 * 1024 * 1024));
    app.get("/v1/test-size", async (request) => "x".repeat(Number((request.query as { kib: string }).kib) * 1024));
    const socket = connect(await startServer(app, 0), "127.0.0.1");
    socket.on("error", () => undefined);
    if (reads) socket.resume(); else socket.pause();
    socket.write(upgrade(path));
    await pause(after);
    const from = performance.now();
    const ms = await Promise.race([app.close().then(() => Math.round(performance.now() - from)), pause(100_000).then(() => -1)]);
    socket.destroy();
    process.stdout.write(`STOP (limit ${UPGRADE_LIMIT_MS}) ${name}: ${ms} ms\n`);
    return ms;
  }));
  for (const ms of took) { expect(ms).toBeGreaterThanOrEqual(0); expect(ms).toBeLessThan(60_000); }
}, 140_000);
