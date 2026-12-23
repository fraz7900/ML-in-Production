import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import net from "node:net";
import { fileURLToPath } from "node:url";

import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { Revocations } from "./auth/revocations.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const backendDir = fileURLToPath(new URL("..", import.meta.url));
const entryArgs = ["--import", "tsx", "src/index.ts"];

function listenOnFreePort(): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function portOf(server: net.Server): number {
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("no port");
  return address.port;
}

function closeServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function freePort(): Promise<number> {
  const probe = await listenOnFreePort();
  const port = portOf(probe);
  await closeServer(probe);
  return port;
}

async function waitForHealth(port: number, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (response.status === 200) return;
    } catch {
      // Wait for startup.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("server did not become ready");
}

async function register(port: number, handle: string) {
  const response = await fetch(`http://127.0.0.1:${port}/v1/accounts`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      installId: randomUUID(),
      handle,
      clientVersion: "1.0.0",
      acceptedTermsVersion: "2026-01-01",
      declaredAdult: true,
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { accountId: string; sessionToken: string };
}

async function waitForLockWaiter(pool: Awaited<ReturnType<typeof isolatedDatabase>>["pool"], appName: string): Promise<number> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const { rows } = await pool.query<{ pid: number }>(`
      SELECT pid FROM pg_stat_activity
      WHERE application_name = $1 AND state = 'active' AND wait_event_type = 'Lock'
    `, [appName]);
    if (rows[0]) return rows[0].pid;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("did not find waiting query in pg_stat_activity");
}

describe.skipIf(skipDbTests)("lost in-use database connection (T-048 S7)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); });

  it("keeps index.ts alive when Postgres terminates a connection that is in use", { timeout: 25_000 }, async () => {
    const port = await freePort();
    const appName = newOpaqueId("t048s7").toLowerCase().replaceAll("-", "_").slice(0, 63);
    const serverUrl = new URL(db.config.DATABASE_URL);
    serverUrl.searchParams.set("application_name", appName);

    const child = spawn(process.execPath, entryArgs, {
      cwd: backendDir,
      env: {
        ...process.env,
        DEPLOY_ENV: "test",
        DATABASE_URL: serverUrl.href,
        REDIS_URL: db.config.REDIS_URL,
        PORT: String(port),
      },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));

    const locker = await db.pool.connect();
    try {
      await waitForHealth(port);
      const a = await register(port, "lost_conn_a");
      const b = await register(port, "lost_conn_b");
      const setProfile = (token: string) => fetch(`http://127.0.0.1:${port}/v1/me/profile`, {
        method: "PUT",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ interests: ["music"], languages: ["en"] }),
      });
      expect((await setProfile(b.sessionToken)).status).toBe(200);

      // Lock account A's session row so POST /v1/session/renew waits inside transact() (pool.connect()).
      const sessionRows = await db.pool.query<{ token_hash: string }>(
        "SELECT token_hash FROM sessions WHERE account_id = $1",
        [a.accountId],
      );
      await locker.query("BEGIN");
      await locker.query("SELECT token_hash FROM sessions WHERE token_hash = $1 FOR UPDATE", [sessionRows.rows[0]!.token_hash]);

      const blockedRequest = fetch(`http://127.0.0.1:${port}/v1/session/renew`, {
        method: "POST",
        headers: { authorization: `Bearer ${a.sessionToken}` },
      }).then(
        (response) => ({ status: response.status }),
        (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }),
      );
      const pid = await waitForLockWaiter(db.pool, appName);

      // An uninvolved request runs normally while account A's connection is waiting on a row lock.
      const uninvolved = await fetch(`http://127.0.0.1:${port}/v1/me/profile`, {
        headers: { authorization: `Bearer ${b.sessionToken}` },
      });
      expect(uninvolved.status).toBe(200);

      // Terminate only this waiting connection, matched by this test's unique application_name.
      await db.pool.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid = $1 AND application_name = $2",
        [pid, appName],
      );

      const blockedResult = await blockedRequest;
      await locker.query("ROLLBACK");

      // Give Node a moment to surface any uncaughtException.
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(child.exitCode, `stderr=${stderr} stdout=${stdout}`).toBeNull();
      expect(blockedResult).toEqual({ status: expect.any(Number) });
      expect([500, 503]).toContain((blockedResult as { status: number }).status);

      // The next request works on a fresh connection.
      const retry = await setProfile(a.sessionToken);
      expect(retry.status).toBe(200);

      // No database details leaked into output.
      expect(stderr).toBe("");
      expect(stdout).not.toMatch(/yaarian_t009_test|UPDATE accounts|127\.0\.0\.1|postgres/i);
    } finally {
      await locker.query("ROLLBACK").catch(() => undefined);
      locker.release();
      if (child.exitCode === null) {
        child.kill("SIGTERM");
        await exited;
      }
    }
  });

  it("discards a lost in-use connection, logs once per loss, and keeps Revocations working", { timeout: 15_000 }, async () => {
    const appName = newOpaqueId("t048s7p").toLowerCase().replaceAll("-", "_").slice(0, 63);
    const pool = new Pool({ connectionString: db.config.DATABASE_URL, max: 1, application_name: appName });
    const lines: string[] = [];
    const app = buildApp({ pool, config: db.config, redisPrefix: db.redisPrefix, log: (line) => lines.push(line) });
    const revocations = new Revocations(pool);
    try {
      // 1. In-use termination: discards the broken connection and logs once.
      const first = await pool.connect();
      const firstPid = (await first.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      const running = first.query("SELECT pg_sleep(5)").catch((error: unknown) => error);
      await db.pool.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid = $1 AND application_name = $2",
        [firstPid, appName],
      );
      expect(await running).toBeInstanceOf(Error);
      first.release();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(lines).toEqual(['{"error":"internal"}\n']);

      // Next request gets a fresh backend pid (the broken connection did not go back into the pool).
      const secondPid = (await pool.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      expect(secondPid).not.toBe(firstPid);

      // 2. Idle termination: deduplicates client and pool error events into one log line.
      lines.length = 0;
      await db.pool.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid = $1 AND application_name = $2",
        [secondPid, appName],
      );
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(lines).toEqual(['{"error":"internal"}\n']);

      // 3. Revocations still invokes its own error handler and closes subscriptions.
      await revocations.listen();
      let closed = false;
      const unsubscribe = revocations.subscribe({
        accountId: "acct_test",
        tokenHash: "hash_test",
        expiresAt: new Date(Date.now() + 60_000),
        checkedAt: new Date(),
      }, () => { closed = true; });
      try {
        await db.pool.query(
          "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1",
          [appName],
        );
        const deadline = Date.now() + 3_000;
        while (!closed && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        expect(closed).toBe(true);
      } finally {
        unsubscribe();
      }
      // Pool still works after Revocations loses its LISTEN connection.
      expect((await pool.query<{ ok: number }>("SELECT 1 AS ok")).rows[0]?.ok).toBe(1);
    } finally {
      await revocations.close();
      await app.close();
      await pool.end();
    }
  });
});
