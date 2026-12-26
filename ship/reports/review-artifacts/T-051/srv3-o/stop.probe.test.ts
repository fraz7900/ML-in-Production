// J3d (F-T-051-451, 463): does a server with pools of its own, as the executable has, end when an events socket was used?
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const LIMIT = 60_000;
const BACKEND = new URL("../../projects/yaarian/services/backend/", import.meta.url).pathname;
const freePort = () => new Promise<number>((resolve) => {
  const server = createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address() as { port: number };
    server.close(() => resolve(port));
  });
});
const body = (handle: string) => ({ installId: randomUUID(), handle, clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
const open = (port: number, token: string) => new Promise<WebSocket>((resolve, reject) => {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", token]);
  socket.onopen = () => resolve(socket);
  socket.onerror = () => reject(new Error("not opened"));
});

describe("J3d stop with own pools", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); });
  afterAll(async () => { await suite?.close(); });

  it.each(["no socket", "socket closed before the stop", "socket open at the stop"])("OWN POOLS, %s", async (how) => {
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix });
    const port = await startServer(app, 0);
    const made = await app.inject({ method: "POST", url: "/v1/accounts", payload: body(`own_${"abc"[["no", "cl", "op"].indexOf(how.slice(0, 2)) + 0] ?? how.slice(7, 9)}`) });
    expect(made.statusCode, made.body).toBe(201);
    if (how !== "no socket") {
      const socket = await open(port, made.json().sessionToken);
      if (how.includes("closed")) { socket.close(); await pause(300); }
    }
    const from = performance.now();
    const ended = await Promise.race([app.close().then(() => "stopped", (error: Error) => `rejected ${error.message}`), pause(LIMIT).then(() => "STILL STOPPING")]);
    console.log(`OWN ${how}: ${ended} after ${Math.round(performance.now() - from)} ms`);
    expect(ended).toBe("stopped");
  });

  it.each([false, true])("EXECUTABLE, SIGTERM, events socket used: %s", async (used) => {
    const port = await freePort();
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
      const made = await fetch(`http://127.0.0.1:${port}/v1/accounts`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(body(used ? "exe_used" : "exe_unused")) });
      const { sessionToken } = await made.json() as { sessionToken: string };
      if (used) await open(port, sessionToken);
      const from = performance.now();
      child.kill("SIGTERM");
      const ended = await Promise.race([exited, pause(LIMIT).then(() => "STILL RUNNING")]);
      console.log(`EXECUTABLE used=${used}: ${ended} after ${Math.round(performance.now() - from)} ms; log: ${out.split("\n").slice(-4).join(" ")}`);
      expect(ended).toBe("exit 0");
    } finally {
      if (child.exitCode === null) child.kill("SIGKILL"); // this child alone, which the test started itself
    }
  });
});
