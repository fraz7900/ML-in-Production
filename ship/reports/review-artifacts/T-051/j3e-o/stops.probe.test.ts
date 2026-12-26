// J3d (F-T-051-451, 463): every kind of stop at once, one worker. "own" = the server made its pools, as the executable does,
// and ends them itself; "given" = the pool comes from the test, and nobody ends it. A stop that hangs is called so after LIMIT.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { connect, createServer } from "node:net";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const LIMIT = 25_000;
const BACKEND = new URL("../../projects/yaarian/services/backend/", import.meta.url).pathname;
let handles = 0;
const body = () => ({ installId: randomUUID(), handle: `stop_${"abcdefghijklmnopqrstuvwxyz"[handles++]}`, clientVersion: "2.0.0",
  acceptedTermsVersion: "2026-12-16", declaredAdult: true });
const open = (port: number, token: string) => new Promise<WebSocket>((resolve, reject) => {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", token]);
  socket.onopen = () => resolve(socket);
  socket.onerror = () => reject(new Error("not opened"));
});

// The answer to a LISTEN comes 6 s late for the connections that carry the mark: two of them pass the 10 s of a hook.
const query = Client.prototype.query as (...args: unknown[]) => Promise<unknown>;
Client.prototype.query = async function (this: Client, ...args: unknown[]) {
  const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string }).text ?? "";
  const { options } = (this as unknown as { connectionParameters: { options?: string } }).connectionParameters;
  const reply = await query.apply(this, args);
  if (text.startsWith("LISTEN") && options?.includes("yaarian.mark=slow")) await pause(6_000);
  return reply;
} as typeof Client.prototype.query;

describe("J3d every stop", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); });
  afterAll(async () => { Client.prototype.query = query as typeof Client.prototype.query; });

  const slow = () => {
    const url = new URL(suite.config.DATABASE_URL);
    url.searchParams.set("options", `${url.searchParams.get("options")} -c yaarian.mark=slow`);
    return { ...suite.config, DATABASE_URL: url.href };
  };
  const server = async (own: boolean, config = suite.config) => {
    const { createAppPool } = await import("@src/app.js");
    const pool = own ? undefined : createAppPool(config.DATABASE_URL);
    const app = buildApp({ config, redisPrefix: suite.redisPrefix, ...(pool && { pool }) });
    app.get("/v1/test-long", async () => "x".repeat(16 * 1024 * 1024));
    const port = await startServer(app, 0);
    const person = async () => (await app.inject({ method: "POST", url: "/v1/accounts", payload: body() })).json<{ sessionToken: string }>().sessionToken;
    const stop = async (name: string) => {
      const from = performance.now();
      const how = await Promise.race([app.close().then(() => "stopped", (error: { code?: string }) => `REJECTED ${error.code}`),
        pause(LIMIT).then(() => "HANGS")]);
      const leased = pool ? `, leased ${pool.totalCount - pool.idleCount}` : "";
      console.log(`STOP ${own ? "own  " : "given"} ${name}: ${how} after ${Math.round(performance.now() - from)} ms${leased}`);
      return how + leased;
    };
    return { app, port, person, stop };
  };
  const good = (own: boolean) => own ? "stopped" : "stopped, leased 0";

  for (const own of [true, false]) {
    it.concurrent(`${own ? "own" : "given"}: no socket`, async () => {
      const { stop } = await server(own);
      expect(await stop("no socket")).toBe(good(own));
    });
    it.concurrent(`${own ? "own" : "given"}: one socket, closed before`, async () => {
      const { port, person, stop } = await server(own);
      (await open(port, await person())).close();
      await pause(300);
      expect(await stop("one socket, closed before")).toBe(good(own));
    });
    it.concurrent(`${own ? "own" : "given"}: three healthy sockets`, async () => {
      const { port, person, stop } = await server(own);
      const codes: number[] = [];
      for (let i = 0; i < 3; i++) (await open(port, await person())).onclose = (event) => { codes.push(event.code); };
      expect(await stop("three healthy sockets")).toBe(good(own));
      await pause(200);
      console.log(`CODES ${own ? "own" : "given"} ${codes.join(",")}`);
    });
    it.concurrent(`${own ? "own" : "given"}: a sign-in in a slow LISTEN`, async () => {
      const { port, person, stop } = await server(own, slow());
      const signIn = open(port, await person()).then(() => "opened", () => "refused");
      await pause(1_000);
      const ended = await stop("a sign-in in a slow LISTEN");
      expect([ended, await signIn]).toEqual([good(own), "refused"]);
    });
    it.concurrent(`${own ? "own" : "given"}: a socket that reads nothing`, async () => {
      const { app, port, stop } = await server(own);
      app.server.requestTimeout = 4_000; // the cut comes after it; the limit of the upgrade itself stays at 30 s
      const client = connect({ port, host: "127.0.0.1", allowHalfOpen: true });
      client.on("error", () => undefined).pause();
      client.write(["GET /v1/test-long HTTP/1.1", "Host: x", "Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13",
        `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`, "", ""].join("\r\n"));
      await pause(500);
      const ended = await stop("a socket that reads nothing");
      client.destroy();
      expect(ended).toBe(good(own));
    });
  }

  it.concurrent("another server beside it keeps its socket", async () => {
    const [old, next] = [await server(false), await server(false)];
    await open(old.port, await old.person());
    const kept = await open(next.port, await next.person());
    expect(await old.stop("beside another server")).toBe("stopped, leased 0");
    await pause(500);
    expect(kept.readyState).toBe(WebSocket.OPEN);
    await next.stop("the other one");
  });

  it.concurrent("the executable, SIGTERM after one socket", async () => {
    const port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, "127.0.0.1", () => { const at = (probe.address() as { port: number }).port; probe.close(() => resolve(at)); });
    });
    const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: BACKEND, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, DEPLOY_ENV: "development", DATABASE_URL: suite.config.DATABASE_URL, REDIS_URL: suite.config.REDIS_URL, PORT: String(port) } });
    let out = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { out += chunk; });
    const exited = new Promise<string>((resolve) => child.on("exit", (code, signal) => resolve(`exit ${code ?? signal}`)));
    try {
      for (let tries = 0; !out.includes("commit"); tries++) {
        if (tries > 200) throw new Error(`not started: ${out}`);
        await pause(100);
      }
      const made = await fetch(`http://127.0.0.1:${port}/v1/accounts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body()) });
      await open(port, (await made.json() as { sessionToken: string }).sessionToken);
      const from = performance.now();
      child.kill("SIGTERM");
      const ended = await Promise.race([exited, pause(LIMIT).then(() => "HANGS")]);
      console.log(`EXECUTABLE after one socket: ${ended} after ${Math.round(performance.now() - from)} ms`);
      expect(ended).toBe("exit 0");
    } finally {
      if (child.exitCode === null) child.kill("SIGKILL"); // this child alone, which the test started itself
    }
  });
});
