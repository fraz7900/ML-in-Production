// T-051 J3g (F-T-051-490): src/index.ts exits cleanly on SIGTERM (0 on healthy stop well under 2 s,
// and 0 even when the DB falls silent after an open socket, via the unref'd 2 s exit fallback).
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { connect, createServer, type Socket } from "node:net";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { isolatedDatabase, skipDbTests } from "./test-db.js";

const BACKEND_DIR = fileURLToPath(new URL("..", import.meta.url));
const SILENT_EXIT_LIMIT_MS = 30_000;
const HEALTHY_EXIT_LIMIT_MS = 2_000;

async function startProxy(targetPort: number) {
  let hole = false;
  const sockets = new Set<Socket>();
  const server = createServer({ allowHalfOpen: true }, (near) => {
    const far = connect({ port: targetPort, host: "127.0.0.1", allowHalfOpen: true });
    for (const s of [near, far]) {
      sockets.add(s);
      s.on("error", () => undefined).on("close", () => sockets.delete(s));
    }
    near.on("data", (chunk) => { if (!hole) far.write(chunk); });
    far.on("data", (chunk) => { if (!hole) near.write(chunk); });
    near.on("end", () => { if (!hole) far.end(); });
    far.on("end", () => { if (!hole) near.end(); });
    near.on("close", () => far.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (typeof addr !== "object" || addr === null) throw new Error("proxy has no port");
  return {
    port: addr.port,
    silence: () => { hole = true; },
    end: () => { server.close(); for (const s of sockets) s.destroy(); },
  };
}

async function freePort(): Promise<number> {
  const probe = createServer();
  return new Promise((resolve) => {
    probe.listen(0, "127.0.0.1", () => {
      const addr = probe.address();
      const port = typeof addr === "object" && addr !== null ? addr.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

describe.skipIf(skipDbTests)("T-051 J3g index.ts shutdown exit (F-T-051-490)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
  afterAll(async () => { await suite?.close(); }, 15_000);

  async function runChild(silenceAfterOpen: boolean): Promise<{ code: number | null; signal: NodeJS.Signals | null; ms: number }> {
    const dbUrl = new URL(suite.config.DATABASE_URL);
    const proxy = await startProxy(Number(dbUrl.port || 5432));
    dbUrl.port = String(proxy.port);
    const port = await freePort();
    let child: ChildProcess | undefined;
    let out = "";
    try {
      child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
        cwd: BACKEND_DIR,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          DEPLOY_ENV: "development",
          DATABASE_URL: dbUrl.href,
          REDIS_URL: suite.config.REDIS_URL,
          PORT: String(port),
        },
      });
      child.stdout?.on("data", (chunk) => { out += String(chunk); });
      child.stderr?.on("data", (chunk) => { out += String(chunk); });
      const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
        child!.once("exit", (code, signal) => resolve({ code, signal }));
      });
      for (let i = 0; !out.includes("commit"); i += 1) {
        if (i > 200) throw new Error(`child did not start: ${out}`);
        await pause(100);
      }
      if (silenceAfterOpen) {
        const made = await fetch(`http://127.0.0.1:${port}/v1/accounts`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            installId: randomUUID(),
            handle: `j3g_${Date.now().toString(36).slice(-6)}`,
            clientVersion: "2.0.0",
            acceptedTermsVersion: "2026-12-16",
            declaredAdult: true,
          }),
        });
        expect(made.status).toBe(201);
        const { sessionToken } = (await made.json()) as { sessionToken: string };
        await new Promise<void>((resolve, reject) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", sessionToken]);
          ws.onopen = () => resolve();
          ws.onerror = () => reject(new Error("ws failed to open"));
        });
        await pause(300);
        proxy.silence();
      }
      const start = performance.now();
      child.kill("SIGTERM");
      const limit = silenceAfterOpen ? SILENT_EXIT_LIMIT_MS : HEALTHY_EXIT_LIMIT_MS;
      const result = await Promise.race([
        exited,
        pause(limit, "timeout" as const, { ref: false }),
      ]);
      const ms = Math.round(performance.now() - start);
      if (result === "timeout") throw new Error(`child did not exit within ${limit} ms`);
      return { ...result, ms };
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      proxy.end();
    }
  }

  it("exits 0 well before 2 s on a healthy SIGTERM", async () => {
    const res = await runChild(false);
    expect(res.code).toBe(0);
    expect(res.signal).toBeNull();
    expect(res.ms).toBeLessThan(HEALTHY_EXIT_LIMIT_MS);
  });

  it("exits 0 within limit when DB falls silent after an open socket", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(1798243220313);
    try {
      const res = await runChild(true);
      expect(res.code).toBe(0);
      expect(res.signal).toBeNull();
      expect(res.ms).toBeLessThan(SILENT_EXIT_LIMIT_MS);
    } finally {
      clock.mockRestore();
    }
  });
});
