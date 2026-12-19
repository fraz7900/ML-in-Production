import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { HttpClient } from "./e2e-client.js";

const host = "127.0.0.1";
const startupTimeoutMs = 10_000;

async function availablePort(): Promise<number> {
  const server = createServer();
  server.listen(0, host);
  await once(server, "listening");
  const address = server.address();
  try {
    if (address === null || typeof address === "string") throw new Error("could not allocate an HTTP port");
    return address.port;
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => { if (error) reject(error); else resolve(); });
    });
  }
}

async function stop(child: ChildProcess): Promise<void> {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  const timeout = Symbol("timeout");
  if (await Promise.race([exited, delay(2_000, timeout, { ref: false })]) === timeout) {
    child.kill("SIGKILL");
    await exited;
  }
}

export async function withBackend(run: (base: URL) => Promise<void>): Promise<void> {
  const external = process.env.YAARIAN_E2E_BASE_URL;
  let base: URL;
  let child: ChildProcess | undefined;
  let spawnFailed = false;
  try {
    if (external !== undefined) {
      base = new URL(external);
      if (!["http:", "https:"].includes(base.protocol) || base.href !== `${base.origin}/`) {
        throw new Error("expected a bare HTTP origin");
      }
    } else {
      const port = await availablePort().catch(() => {
        throw new Error("backend not available: could not allocate a local HTTP port");
      });
      base = new URL(`http://${host}:${port}`);
      child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
        cwd: fileURLToPath(new URL("../services/backend/", import.meta.url)),
        env: {
          ...process.env,
          NODE_ENV: "test",
          PORT: String(port),
          LIVEKIT_URL: "ws://localhost:7880",
          WARMUP_MIN_MESSAGES_EACH: "2",
          WARMUP_MIN_AGE_HOURS: "24",
          CALL_RING_TIMEOUT_SECONDS: "2",
        },
        stdio: "ignore",
      });
      child.on("error", () => { spawnFailed = true; });
    }

    const client = new HttpClient(base);
    const deadline = performance.now() + startupTimeoutMs;
    do {
      if (spawnFailed || (child && (child.exitCode !== null || child.signalCode !== null))) break;
      const ready = await client.healthy().catch((error: unknown) => {
        if (error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError")) return false;
        throw new Error("backend not available: /health response failed validation");
      });
      if (ready) {
        await run(base);
        return;
      }
      await delay(100);
    } while (performance.now() < deadline);
    throw new Error("backend not available: /health never became ready");
  } finally {
    if (child) await stop(child);
  }
}
