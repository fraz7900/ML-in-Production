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

export interface AdminDbClient {
  connect(): Promise<unknown>;
  query(sql: string): Promise<unknown>;
  end(): Promise<void>;
  on?(event: "error", listener: (error: Error) => void): unknown;
}

/** Fails when `work` has no answer after `ms`; without `ms` it waits as long as it takes. */
export function within<T>(work: Promise<T>, ms?: number): Promise<T> {
  if (ms === undefined) return work;
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("no answer in time")), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/** An error Postgres itself sent, with its code: the statement was not run. Not so when the connection went. */
function refusalCode(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^(?=.*\d)[0-9A-Z]{5}$/.test(code) && !/^(08|57P)/.test(code) ? code : null;
}

export interface WithBackendOptions {
  /** Limit for each operation on the admin connection; none unless given. */
  dbTimeoutMs?: number;
  liveKitUrl?: string;
  warmupMinMessagesEach?: string;
  warmupMinAgeHours?: string;
  callRingTimeoutSeconds?: string;
  liveKitTokenTtlSeconds?: string;
  onDatabasePlanned?: (database: string) => void | Promise<void>;
  /** Called with the connection standing, directly before CREATE DATABASE; a throw sends none. */
  onDatabaseCreating?: () => void;
  onProcessStarted?: (pid: number) => void | Promise<void>;
  /** Called directly before the server process is started; a throw starts none. */
  onProcessPlanned?: () => void;
  spawnImpl?: typeof spawn;
  createAdminClient?: (connectionString: string) => AdminDbClient;
}

export async function withBackend(
  run: (base: URL) => Promise<void>,
  options: WithBackendOptions = {},
): Promise<void> {
  const external = process.env.YAARIAN_E2E_BASE_URL;
  const spawnFn = options.spawnImpl ?? spawn;
  const createAdmin = options.createAdminClient ?? ((connectionString: string) => new Client({
    connectionString,
    connectionTimeoutMillis: 2_500,
  }));
  let base: URL;
  let child: ChildProcess | undefined;
  let admin: AdminDbClient | undefined;
  let adminUrl: string | undefined;
  let adminLost = false;
  let database: string | undefined;
  let spawnFailed = false;
  let runError: unknown;
  let hasRunError = false;
  let stopError: unknown;
  let hasStopError = false;
  let dropError: unknown;
  let hasDropError = false;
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
      await options.onDatabasePlanned?.(namespace);
      adminUrl = new URL("/postgres", storage.DATABASE_URL).href;
      admin = createAdmin(adminUrl);
      admin.on?.("error", () => { adminLost = true; });
      const failed = "backend not available: could not create isolated test database";
      await admin.connect().catch(() => { throw new Error(failed); });
      options.onDatabaseCreating?.();
      try {
        await within(admin.query(`CREATE DATABASE "${namespace}"`), options.dbTimeoutMs);
        database = namespace;
      } catch (error) {
        const code = refusalCode(error);
        if (code) throw new Error(`${failed}; Postgres refused (code ${code})`, { cause: error });
        // The answer can be lost, or come late, after the database was made.
        throw new Error(`${failed}; it may exist: ${namespace}`, { cause: error });
      }
      const launcher = fileURLToPath(new URL("./e2e-server.ts", import.meta.url));
      const env: NodeJS.ProcessEnv = {
        ...storage,
        TMPDIR: process.env.TMPDIR,
        NODE_ENV: "test",
        DEPLOY_ENV: "test",
        PORT: String(port),
        LIVEKIT_URL: options.liveKitUrl ?? "ws://localhost:7880",
        WARMUP_MIN_MESSAGES_EACH: options.warmupMinMessagesEach ?? "2",
        WARMUP_MIN_AGE_HOURS: options.warmupMinAgeHours ?? "24",
        CALL_RING_TIMEOUT_SECONDS: options.callRingTimeoutSeconds ?? "2",
      };
      if (options.liveKitTokenTtlSeconds !== undefined) {
        env.LIVEKIT_TOKEN_TTL_SECONDS = options.liveKitTokenTtlSeconds;
      }
      options.onProcessPlanned?.();
      child = spawnFn(process.execPath, ["--import", "tsx", launcher], {
        cwd: fileURLToPath(new URL("../", import.meta.url)),
        env,
        stdio: "ignore",
      });
      child.on("error", () => { spawnFailed = true; });
      if (child.pid !== undefined) {
        await options.onProcessStarted?.(child.pid);
      }
    }

    const client = new HttpClient(base);
    const deadline = performance.now() + startupTimeoutMs;
    let ready = false;
    do {
      if (spawnFailed || (child && (child.exitCode !== null || child.signalCode !== null))) break;
      ready = await client.healthy().catch((error: unknown) => {
        if (error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError")) return false;
        throw new Error("backend not available: /health response failed validation");
      });
      if (ready) {
        await run(base);
        break;
      }
      await delay(100);
    } while (performance.now() < deadline);
    if (!ready) {
      throw new Error("backend not available: /health never became ready");
    }
  } catch (error) {
    runError = error;
    hasRunError = true;
  } finally {
    try {
      if (child) {
        try {
          await stop(child);
        } catch (error) {
          stopError = error;
          hasStopError = true;
        }
      }
      if (database) {
        const dropSql = `DROP DATABASE "${database}"`;
        try {
          if (adminLost && adminUrl !== undefined) {
            const freshAdmin = createAdmin(adminUrl);
            freshAdmin.on?.("error", () => {});
            try {
              await freshAdmin.connect();
              await within(freshAdmin.query(dropSql), options.dbTimeoutMs);
            } finally {
              await within(freshAdmin.end(), options.dbTimeoutMs);
            }
          } else {
            await within(admin!.query(dropSql), options.dbTimeoutMs);
          }
        } catch {
          dropError = new Error(`could not drop run-owned test database ${database}`);
          hasDropError = true;
        }
      }
    } finally {
      if (admin) await within(admin.end(), options.dbTimeoutMs).catch(() => {});
    }
  }
  const cleanupErrors: unknown[] = [];
  const leftoverNotes: string[] = [];
  const childLabel = child?.pid !== undefined ? `child process ${child.pid}` : "child process";
  if (hasStopError) {
    cleanupErrors.push(stopError);
    leftoverNotes.push(`${childLabel} could not be stopped`);
  }
  if (hasDropError) {
    cleanupErrors.push(dropError);
    leftoverNotes.push(
      dropError instanceof Error ? dropError.message : `could not drop run-owned test database ${database}`,
    );
  }
  if (hasRunError) {
    if (cleanupErrors.length === 0) throw runError;
    const runMessage = runError instanceof Error ? runError.message : String(runError);
    throw new AggregateError(
      [runError, ...cleanupErrors],
      `${runMessage}; cleanup failed: ${leftoverNotes.join("; ")}`,
    );
  }
  if (hasStopError && hasDropError) {
    throw new AggregateError(
      [stopError, dropError],
      `backend cleanup failed: ${leftoverNotes.join("; ")}`,
    );
  }
  if (hasStopError) {
    const reason = stopError instanceof Error ? stopError.message : String(stopError);
    throw new Error(`${childLabel} could not be stopped: ${reason}`, { cause: stopError });
  }
  if (hasDropError) throw dropError;
}
