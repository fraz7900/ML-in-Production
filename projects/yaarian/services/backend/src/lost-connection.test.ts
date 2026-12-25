import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import net from "node:net";
import { fileURLToPath } from "node:url";

import { newOpaqueId } from "@yaarian/shared";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, createAppPool } from "./app.js";
import { Revocations } from "./auth/revocations.js";
import { transactWithin } from "./budget.js";
import { readConfig } from "./config.js";
import { isConnectionLost, transact } from "./db.js";
import { HttpError } from "./http.js";
import { isolatedDatabase, skipDbTests, testDatabaseName } from "./test-db.js";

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
      expect(stdout).not.toMatch(new RegExp(`${testDatabaseName()}|UPDATE accounts|127\\.0\\.0\\.1|postgres`, "i"));
    } finally {
      await locker.query("ROLLBACK").catch(() => undefined);
      locker.release();
      if (child.exitCode === null) {
        child.kill("SIGTERM");
        await exited;
      }
    }
  });

  it("guards pre-warmed clients, logs once per loss, and keeps Revocations working", { timeout: 15_000 }, async () => {
    const appName = newOpaqueId("t048s7p").toLowerCase().replaceAll("-", "_").slice(0, 63);
    const pool = new Pool({ connectionString: db.config.DATABASE_URL, max: 1, application_name: appName });
    // Pre-warm before buildApp so the connect event has already fired (F-T-048-304).
    const preWarmPid = (await pool.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
    const lines: string[] = [];
    const app = buildApp({ pool, config: db.config, redisPrefix: db.redisPrefix, log: (line) => lines.push(line) });
    const revocations = new Revocations(pool);
    try {
      // 1. Checked-out termination between statements: hold the client until its error event fires
      // so the test fails without buildApp's client error listener (F-T-048-303, F-T-048-282).
      const first = await pool.connect();
      expect(first.listenerCount("error")).toBe(1);
      const firstPid = (await first.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      expect(firstPid).toBe(preWarmPid);
      const errored = new Promise<void>((resolve) => first.once("error", () => resolve()));
      await db.pool.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid = $1 AND application_name = $2",
        [firstPid, appName],
      );
      await errored;
      // Wait briefly so any second error event on the same client has also fired (F-T-048-302, F-T-048-281).
      await new Promise((resolve) => setTimeout(resolve, 100));
      first.release();
      expect(lines).toEqual(['{"error":"internal"}\n']);

      // Next request gets a fresh backend pid (the broken connection did not go back into the pool).
      const secondPid = (await pool.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      expect(secondPid).not.toBe(firstPid);

      // 2. Active pool.query terminated with 57P01 logs exactly one fixed line (F-T-048-302).
      lines.length = 0;
      const activeQuery = pool.query("SELECT pg_sleep(5)").catch((error: unknown) => error);
      await new Promise((resolve) => setTimeout(resolve, 80));
      await db.pool.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid = $1 AND application_name = $2",
        [secondPid, appName],
      );
      expect(await activeQuery).toBeInstanceOf(Error);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(lines).toEqual(['{"error":"internal"}\n']);

      // 3. Idle termination: deduplicates client and pool error events into one log line.
      const thirdPid = (await pool.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      lines.length = 0;
      await db.pool.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid = $1 AND application_name = $2",
        [thirdPid, appName],
      );
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(lines).toEqual(['{"error":"internal"}\n']);

      // 4. Revocations still invokes its own error handler and closes subscriptions.
      await revocations.listen();
      let closed = false;
      const unsubscribe = revocations.subscribe({
        accountId: "acct_test",
        tokenHash: "hash_test",
        expiresAt: new Date(Date.now() + 60_000),
        checkedAt: new Date(),
        status: "active",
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

  it("discards a dying COMMIT connection before a queued request acquires it (F-T-048-301)", { timeout: 20_000 }, async () => {
    const tag = newOpaqueId("t048s7q").toLowerCase().replaceAll("-", "_").slice(0, 63);
    const p = createAppPool(db.config.DATABASE_URL, 1, tag);
    const app = buildApp({ pool: p, config: db.config, redisPrefix: db.redisPrefix });
    const ids: Array<number | null> = [];
    p.on("acquire", (client) => ids.push((client as PoolClient & { processID: number }).processID));
    const post = async (handle: string) => (await app.inject({
      method: "POST",
      url: "/v1/accounts",
      payload: {
        installId: randomUUID(),
        handle,
        clientVersion: "1.0.0",
        acceptedTermsVersion: "2026-01-01",
        declaredAdult: true,
      },
    })).statusCode;
    try {
      await db.pool.query(`
        CREATE OR REPLACE FUNCTION hold_first_s7() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.handle = 's7q_first' THEN PERFORM pg_sleep(5); END IF;
          RETURN NEW;
        END $$;
        DROP TRIGGER IF EXISTS hold_first_s7 ON accounts;
        CREATE CONSTRAINT TRIGGER hold_first_s7 AFTER INSERT ON accounts DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION hold_first_s7()
      `);
      await app.ready();
      const a = post("s7q_first");
      let pid: number | undefined;
      for (let i = 0; i < 100 && !pid; i++) {
        const { rows } = await db.pool.query<{ pid: number }>(
          "SELECT pid FROM pg_stat_activity WHERE application_name = $1 AND query = 'COMMIT' AND wait_event = 'PgSleep'",
          [tag],
        );
        pid = rows[0]?.pid;
        if (!pid) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(pid).toBeDefined();
      const b = post("s7q_second");
      for (let i = 0; i < 100 && p.waitingCount !== 1; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(p.waitingCount).toBe(1);
      const cut = await db.pool.query<{ ok: boolean }>(
        "SELECT pg_terminate_backend(pid) AS ok FROM pg_stat_activity WHERE application_name = $1 AND pid = $2 AND query = 'COMMIT' AND wait_event = 'PgSleep'",
        [tag, pid],
      );
      expect(cut.rows[0]?.ok).toBe(true);
      const [statusA, statusB] = await Promise.all([a, b]);
      expect(statusA).toBe(500);
      expect(statusB).toBe(201);
      expect(ids[1]).not.toBe(pid);
    } finally {
      await db.pool.query("DROP TRIGGER IF EXISTS hold_first_s7 ON accounts; DROP FUNCTION IF EXISTS hold_first_s7()").catch(() => undefined);
      await app.close();
      await p.end();
    }
  });

  it("isolates a queued request when one of six production foreground slots dies in COMMIT (F-T-048-301)", { timeout: 25_000 }, async () => {
    const tag = newOpaqueId("t048s7p6").toLowerCase().replaceAll("-", "_").slice(0, 63);
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.set("application_name", tag);
    const config = readConfig({
      ...process.env,
      DATABASE_URL: url.href,
      DB_VIEWER_SLOTS: "1",
      DB_PRE_AUTH_POOL_SIZE: "2",
      DB_FOREGROUND_POOL_SIZE: "6",
    });
    const app = buildApp({ config, redisPrefix: db.redisPrefix });
    const post = async (handle: string) => (await app.inject({
      method: "POST",
      url: "/v1/accounts",
      payload: {
        installId: randomUUID(),
        handle,
        clientVersion: "1.0.0",
        acceptedTermsVersion: "2026-01-01",
        declaredAdult: true,
      },
    })).statusCode;
    const holder = await db.pool.connect();
    try {
      await db.pool.query(`
        CREATE TABLE IF NOT EXISTS gate_s7(i int);
        CREATE OR REPLACE FUNCTION pause_s7() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.handle = 's7p6_first' THEN PERFORM pg_sleep(5);
          ELSIF NEW.handle <> 's7p6_second' THEN PERFORM 1 FROM gate_s7; END IF;
          RETURN NEW;
        END $$;
        DROP TRIGGER IF EXISTS pause_s7 ON accounts;
        CREATE CONSTRAINT TRIGGER pause_s7 AFTER INSERT ON accounts DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION pause_s7()
      `);
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE gate_s7 IN ACCESS EXCLUSIVE MODE");
      await app.ready();
      const others = ["one", "two", "three", "four", "five"].map((name) => post(`s7p6_${name}`));
      const a = post("s7p6_first");
      let pid: number | undefined;
      for (let i = 0; i < 100 && !pid; i++) {
        const { rows } = await db.pool.query<{ pid: number; wait_event: string | null; wait_event_type: string | null }>(
          "SELECT pid, wait_event, wait_event_type FROM pg_stat_activity WHERE application_name = $1 AND query = 'COMMIT' AND state = 'active'",
          [tag],
        );
        if (rows.filter((row) => row.wait_event_type === "Lock").length === 5 && rows.some((row) => row.wait_event === "PgSleep")) {
          pid = rows.find((row) => row.wait_event === "PgSleep")?.pid;
        }
        if (!pid) await new Promise((resolve) => setTimeout(resolve, 15));
      }
      expect(pid).toBeDefined();
      const b = post("s7p6_second");
      await new Promise((resolve) => setTimeout(resolve, 120));
      const cut = await db.pool.query<{ ok: boolean }>(
        "SELECT pg_terminate_backend(pid) AS ok FROM pg_stat_activity WHERE application_name = $1 AND pid = $2 AND query = 'COMMIT' AND wait_event = 'PgSleep'",
        [tag, pid],
      );
      expect(cut.rows[0]?.ok).toBe(true);
      const [statusA, statusB] = await Promise.all([a, b]);
      await holder.query("ROLLBACK");
      expect(statusA).toBe(500);
      expect(statusB).toBe(201);
      expect(await Promise.all(others)).toEqual([201, 201, 201, 201, 201]);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
      await db.pool.query("DROP TRIGGER IF EXISTS pause_s7 ON accounts; DROP FUNCTION IF EXISTS pause_s7(); DROP TABLE IF EXISTS gate_s7").catch(() => undefined);
      await app.close();
    }
  });
});

describe("isConnectionLost and discard rules (T-048 S7)", () => {
  function fakePool(respond: (sql: string) => Promise<unknown>) {
    const released: unknown[] = [];
    const client = {
      query: async (sql: string | { text: string }) => respond(typeof sql === "string" ? sql : sql.text),
      release: (error?: unknown) => { released.push(error); },
    };
    return {
      pool: { connect: async () => client } as unknown as Pool,
      released,
    };
  }

  it("classifies only PostgreSQL fatal connection states (57P01-03, class 08) as lost", () => {
    for (const error of [
      Object.assign(new Error("admin"), { code: "57P01" }),
      Object.assign(new Error("crash"), { code: "57P02" }),
      Object.assign(new Error("startup"), { code: "57P03" }),
      Object.assign(new Error("conn"), { code: "08006" }),
      Object.assign(new Error("proto"), { code: "08P01" }),
    ]) {
      expect(isConnectionLost(error)).toBe(true);
    }
    for (const error of [
      Object.assign(new Error("reset"), { code: "ECONNRESET" }),
      new Error("Connection terminated unexpectedly"),
      Object.assign(new Error("unique"), { code: "23505" }),
      Object.assign(new Error("lock"), { code: "55P03" }),
      Object.assign(new Error("cancel"), { code: "57014" }),
      Object.assign(new Error("deadlock"), { code: "40P01" }),
    ]) {
      expect(isConnectionLost(error)).toBe(false);
    }
  });

  it("discards on 57P01, preserves ordinary COMMIT SQLSTATE without discarding, and never double-releases on expiry", async () => {
    const constraint = Object.assign(new Error("deferred"), { code: "23505" });
    const commitFail = fakePool(async (sql) => {
      if (sql === "COMMIT") throw constraint;
      return { rows: [] };
    });
    await expect(transact(commitFail.pool, async () => "ok")).rejects.toBe(constraint);
    expect(commitFail.released).toEqual([undefined]);

    const errorCommit = fakePool(async (sql) => {
      if (sql === "COMMIT") throw Object.assign(new Error("gone"), { code: "57P01" });
      return { rows: [] };
    });
    await expect(transact(errorCommit.pool, async () => { throw new HttpError(409, "conflict", true); }))
      .rejects.toMatchObject({ code: "57P01" });
    expect(errorCommit.released).toHaveLength(1);
    expect(errorCommit.released[0]).toMatchObject({ code: "57P01" });

    const expired = fakePool(async (sql) => {
      if (sql === "SELECT 1") throw new Error("Query read timeout");
      return { rows: [] };
    });
    await expect(transact(expired.pool, async (db) => db.query("SELECT 1"))).rejects.toThrow("Query read timeout");
    expect(expired.released).toHaveLength(1);

    const beginGone = fakePool(async (sql) => {
      if (sql === "BEGIN") throw Object.assign(new Error("gone"), { code: "57P01" });
      return { rows: [] };
    });
    await expect(transactWithin(beginGone.pool, 1000, async () => "ok")).rejects.toMatchObject({ code: "57P01" });
    expect(beginGone.released).toHaveLength(1);
    expect(beginGone.released[0]).toMatchObject({ code: "57P01" });

    const commitGone = fakePool(async (sql) => {
      if (sql === "COMMIT") throw Object.assign(new Error("gone"), { code: "57P01" });
      return { rows: [] };
    });
    await expect(transactWithin(commitGone.pool, 1000, async () => "ok")).rejects.toMatchObject({ code: "57P01" });
    expect(commitGone.released).toHaveLength(1);
    expect(commitGone.released[0]).toMatchObject({ code: "57P01" });
  });
});
