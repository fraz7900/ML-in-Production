import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { Client } from "pg";

import { HttpClient } from "./e2e-client.js";

const host = "127.0.0.1";
const startupTimeoutMs = 10_000;

export function isolatedStorage(namespace: string) {
  assert(/^yaarian_e2e_[0-9a-f]{24}$/.test(namespace), "invalid e2e storage namespace");
  return {
    DATABASE_URL: `postgresql://yaarian:yaarian_dev_only@${host}:5432/${namespace}`, // pragma: allowlist secret
    REDIS_URL: `redis://${host}:6379`,
    REDIS_PREFIX: namespace,
  };
}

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
  let admin: Client | undefined;
  let database: string | undefined;
  let spawnFailed = false;
  try {
    if (external !== undefined) {
      // The caller provisions isolated storage and test settings for an existing backend.
      base = new URL(external);
    } else {
      const port = await availablePort().catch(() => {
        throw new Error("backend not available: could not allocate a local HTTP port");
      });
      base = new URL(`http://${host}:${port}`);
      const namespace = `yaarian_e2e_${randomBytes(12).toString("hex")}`;
      const storage = isolatedStorage(namespace);
      admin = new Client({
        connectionString: new URL("/postgres", storage.DATABASE_URL).href,
        connectionTimeoutMillis: 2_500,
      });
      try {
        await admin.connect();
        await admin.query(`CREATE DATABASE "${namespace}"`);
        database = namespace;
      } catch {
        throw new Error("backend not available: could not create isolated test database");
      }
      const launcher = fileURLToPath(new URL("./e2e-server.ts", import.meta.url));
      child = spawn(process.execPath, ["--import", "tsx", launcher], {
        cwd: fileURLToPath(new URL("../", import.meta.url)),
        env: {
          ...storage,
          TMPDIR: process.env.TMPDIR,
          NODE_ENV: "test",
          DEPLOY_ENV: "test",
          PORT: String(port),
          LIVEKIT_URL: "ws://localhost:7880",
          WARMUP_MIN_MESSAGES_EACH: "2",
          WARMUP_MIN_AGE_HOURS: "24",
          CALL_RING_TIMEOUT_SECONDS: "2",
        },
        stdio: ["ignore", "ignore", "inherit"],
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
    try {
      if (child) await stop(child);
      if (database) {
        await admin!.query(`DROP DATABASE "${database}"`).catch(() => {
          throw new Error(`could not drop run-owned test database ${database}`);
        });
      }
    } finally {
      await admin?.end();
    }
  }
}
