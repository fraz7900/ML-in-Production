// T-056 A5: the switch for files, its two limits, the sum of the connections and the files pool. `on` never starts yet.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "./app.js";
import * as cleaner from "./auth/small-clean.js";
import { connectionsNeeded, readConfig } from "./config.js";
import { createLogging } from "./logging.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const LIMITS = { FILES_MAX_TOTAL_MB: "5000", FILES_MAX_EVIDENCE_MB: "1000" };
const LIMIT_NAMES = Object.keys(LIMITS) as (keyof typeof LIMITS)[];
const DEPLOYED = { DATABASE_URL: "postgresql://127.0.0.1:1/x", REDIS_URL: "redis://127.0.0.1:1",
  LIVEKIT_URL: "wss://voice.example.com", LIVEKIT_API_KEY: "example", LIVEKIT_API_SECRET: "x".repeat(32), // pragma: allowlist secret
  DISCOVERY_CURSOR_SECRET: "x".repeat(32), LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive", CONSENT_ERA: "1",
  INVITATION_REQUIRED: "true", FRIEND_CALLS_ENABLED: "false", ERASING: "off" };
const read = (settings: Record<string, string>) => readConfig({ DEPLOY_ENV: "test", ...settings });
// "starts", the fixed word of the refusal, or startup_failed as index.ts would say it.
const word = (settings: Record<string, string>) => {
  try {
    read(settings);
    return "starts";
  } catch (error) {
    return (error as { startupCode?: string }).startupCode ?? "startup_failed";
  }
};

describe("T-056 A5: the settings for files", () => {
  it("is off and has no limits when nothing is said", () => {
    expect(read({})).toMatchObject({ FILES: "off" });
    expect([read({}).FILES_MAX_TOTAL_MB, read({}).FILES_MAX_EVIDENCE_MB]).toEqual([undefined, undefined]);
    expect(read({ FILES: "off" }).FILES).toBe("off");
  });

  it("starts while off with one limit or both", () => {
    for (const name of LIMIT_NAMES) expect(read({ [name]: "1" })[name]).toBe(1);
    expect(read({ FILES: "off", ...LIMITS })).toMatchObject({ FILES_MAX_TOTAL_MB: 5000, FILES_MAX_EVIDENCE_MB: 1000 });
  });

  // F-T-052-2210: the refusals are the same while the erasing job does everything.
  it.each(["development", "test", "staging", "production"].flatMap((env) => [[env, "off"], [env, "all"]]))(
    "never starts `on` in %s with ERASING=%s", (DEPLOY_ENV, ERASING) => {
    const on = { ...DEPLOYED, DEPLOY_ENV, ERASING, FILES: "on" };
    expect(word({ ...on, FILES: "off" })).toBe("starts");
    expect(word(on)).toBe("files_limit_setting_required");
    for (const name of LIMIT_NAMES) expect(word({ ...on, [name]: "1" }), name).toBe("files_limit_setting_required");
    expect(word({ ...on, ...LIMITS })).toBe("files_not_built");
  });

  it.each(["", "ON", "true", "yes", "all"])("refuses the word %j for FILES", (FILES) => {
    expect(word({ FILES, ...LIMITS })).toBe("startup_failed");
  });

  it("takes the largest safe integer as a limit", () => {
    for (const name of LIMIT_NAMES) expect(read({ [name]: "9007199254740991" })[name]).toBe(Number.MAX_SAFE_INTEGER);
  });

  // F-T-056-260: the text itself is held, because 0.99999999999999999 becomes the number 1.
  it.each(["0", "-1", "1.5", "", "many", "0.99999999999999999", "1.0", "1e3", "0x10", " 5", "5\n", "05", "+5",
    "9007199254740993"])("refuses a limit of %j, also while off", (value) => {
    for (const name of LIMIT_NAMES) {
      for (const FILES of ["off", "on"]) expect(word({ FILES, ...LIMITS, [name]: value }), name).toBe("startup_failed");
    }
  });
});

describe("T-056 A5: the sum of the connections", () => {
  it("counts three more when files are on", () => {
    const config = read({});
    expect(connectionsNeeded(config)).toBe(35);
    expect(connectionsNeeded({ ...config, FILES: "on" })).toBe(38);
    for (const size of ["DB_FOREGROUND_POOL_SIZE", "DB_MAINTENANCE_POOL_SIZE", "DB_DELIVERY_POOL_SIZE",
      "DB_PRE_AUTH_POOL_SIZE"] as const) {
      expect(connectionsNeeded({ ...config, [size]: config[size] + 1 }), size).toBe(36);
    }
  });

  it("is what readConfig holds DB_MAX_CONNECTIONS to, before the word for `on`", () => {
    const tooFew = /Pool sizes must leave 10 Postgres connections in reserve/;
    expect(word({ DB_MAX_CONNECTIONS: "35" })).toBe("starts");
    expect(() => read({ DB_MAX_CONNECTIONS: "34" })).toThrow(tooFew);
    const on = { FILES: "on", ...LIMITS };
    for (const DB_MAX_CONNECTIONS of ["35", "37"]) expect(() => read({ ...on, DB_MAX_CONNECTIONS })).toThrow(tooFew);
    expect(word({ ...on, DB_MAX_CONNECTIONS: "38" })).toBe("files_not_built");
  });
});

describe("T-056 A5: the two words for the log", () => {
  it.each(["files_full", "files_nearly_full"] as const)("writes %s as it stands", (code) => {
    const lines: string[] = [];
    createLogging((line) => lines.push(line)).warnNotice(code);
    expect(lines).toEqual([`{"error":"${code}"}\n`]);
  });
});

describe("T-056 A5: the start of the real program", () => {
  it("says one word for `on` and has opened no connection", async () => {
    let connections = 0;
    const server = createServer((socket) => { connections++; socket.destroy(); });
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
    const { port } = server.address() as { port: number };
    const settings = { ...DEPLOYED, DEPLOY_ENV: "production", PORT: "0",
      DATABASE_URL: `postgresql://yaarian@127.0.0.1:${port}/x`, REDIS_URL: `redis://127.0.0.1:${port}` };
    const start = (extra: Record<string, string>) => new Promise((ended) => {
      const child = execFile(process.execPath, ["--import", "tsx", "src/index.ts"], {
        cwd: fileURLToPath(new URL("..", import.meta.url)), timeout: 20_000,
        env: { PATH: process.env.PATH, ...settings, ...extra },
      }, (_error, stdout, stderr) => ended({ status: child.exitCode, stdout, stderr }));
    });
    try {
      for (const ERASING of ["off", "all"]) {
        expect(await start({ ERASING, FILES: "on" }), ERASING)
          .toEqual({ status: 1, stdout: "", stderr: "files_limit_setting_required\n" });
        expect(await start({ ERASING, FILES: "on", ...LIMITS }), ERASING)
          .toEqual({ status: 1, stdout: "", stderr: "files_not_built\n" });
      }
      expect(connections).toBe(0);
      // The same start with files off does reach for the database, so a connection would have been counted.
      expect(await start({})).toEqual({ status: 1, stdout: "", stderr: "startup_failed\n" });
      expect(connections).toBeGreaterThan(0);
    } finally {
      server.close();
    }
  }, 150_000);
});

describe.skipIf(skipDbTests)("T-056 A5: the files pool (requires compose)", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 40_000);
  afterAll(async () => { await suite?.close(); });

  it("is used by nobody, reports an idle connection that breaks, and stays its owner's to close", async () => {
    // Not the production name: files-off.test.ts looks for that one in the whole database (F-T-056-261).
    const files = createAppPool(suite.config.DATABASE_URL, 3, "yaarian_test_handed_in");
    const lines: string[] = [];
    const shared = suite.pool;
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, log: (line) => lines.push(line),
      pools: { foreground: shared, maintenance: shared, delivery: shared, preAuth: shared, files } });
    try {
      await app.ready();
      const signUp = { installId: randomUUID(), handle: "files_pool", clientVersion: "1.0.0",
        acceptedTermsVersion: "2026-12-16", declaredAdult: true };
      expect((await app.inject({ method: "POST", url: "/v1/accounts", payload: signUp })).statusCode).toBe(201);
      expect(files.totalCount).toBe(0);
      const { rows: [own] } = await files.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
      expect(files.idleCount).toBe(1);
      await shared.query("SELECT pg_terminate_backend($1)", [own!.pid]);
      await expect.poll(() => files.totalCount, { timeout: 10_000 }).toBe(0);
      expect(lines.filter((line) => line.includes('"error"'))).toEqual(['{"error":"internal"}\n']);
      await app.close();
      expect(files.ended).toBe(false);
    } finally {
      await app.close();
      if (!files.ended) await files.end();
    }
  }, 40_000);

  // Under the production name, so without a connection, which files-off.test.ts would see (F-T-056-261, 331).
  it("logs an error of the pool also under its real name", async () => {
    const files = createAppPool(suite.config.DATABASE_URL, 3, "yaarian_files");
    const lines: string[] = [];
    const shared = suite.pool;
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, log: (line) => lines.push(line),
      pools: { foreground: shared, maintenance: shared, delivery: shared, preAuth: shared, files } });
    try {
      await app.ready();
      files.emit("error", new Error("synthetic"), {} as never);
      expect(lines.filter((line) => line.includes('"error"'))).toEqual(['{"error":"internal"}\n']);
      expect(files.totalCount).toBe(0);
    } finally {
      await app.close();
      await files.end();
    }
  }, 40_000);

  it("makes no receiver without a kind, though the pool for files is there", async () => {
    const files = createAppPool(suite.config.DATABASE_URL, 3, "yaarian_test_handed_in");
    const fileRoutes = vi.fn();
    const shared = suite.pool;
    const app = buildApp({ config: { ...suite.config, FILES_MAX_TOTAL_MB: 100 }, redisPrefix: suite.redisPrefix,
      pools: { foreground: shared, maintenance: shared, delivery: shared, preAuth: shared, files }, fileRoutes });
    try {
      await app.ready();
      expect(fileRoutes).not.toHaveBeenCalled();
    } finally {
      await app.close();
      await files.end();
    }
  }, 40_000);

  // The pools that an app made itself and ended at its stop, by name. `fail` names one whose close fails.
  async function stop(FILES: "off" | "on", fail?: string, maintenance = false) {
    const ended: string[] = [];
    const sizes: Record<string, number | undefined> = {};
    const end = Pool.prototype.end as (this: Pool) => Promise<void>;
    const spy = vi.spyOn(Pool.prototype, "end").mockImplementation((async function (this: Pool) {
      const name = this.options.application_name!;
      sizes[name] = this.options.max;
      if (name === fail) {
        void end.call(this);
        throw new Error(`${name} did not close`);
      }
      await end.call(this);
      ended.push(name);
    }) as never);
    try {
      const app = buildApp({ config: { ...suite.config, FILES }, redisPrefix: suite.redisPrefix, maintenance });
      // A start that fails leaves no pool open, and its error is the one that comes out.
      await app.ready().then(undefined, async (error: unknown) => {
        await app.close().catch(() => {});
        throw error;
      });
      const failure = await app.close().then(() => undefined, (error: Error) => error.message);
      return { ended: ended.sort(), sizes, failure };
    } finally {
      spy.mockRestore();
    }
  }
  const NAMES = ["yaarian_delivery", "yaarian_foreground", "yaarian_maintenance", "yaarian_pre_auth", "yaarian_ready"];
  const WITH_FILES = ["yaarian_delivery", "yaarian_files", ...NAMES.slice(1)];

  it("is made with three connections when files are on, and closed at a stop", async () => {
    const { ended, sizes, failure } = await stop("on");
    expect({ ended, failure }).toEqual({ ended: WITH_FILES, failure: undefined });
    expect(sizes.yaarian_files).toBe(3);
  }, 40_000);

  it("is not made while files are off", async () => {
    expect((await stop("off")).ended).toEqual(NAMES);
  }, 40_000);

  it("says the failed background job first when a pool fails to close too", async () => {
    const job = vi.spyOn(cleaner, "startSmallClean")
      .mockReturnValue({ close: () => Promise.reject(new Error("the job failed")) } as never);
    try {
      expect((await stop("on", "yaarian_foreground", true)).failure).toBe("the job failed");
      expect(job).toHaveBeenCalledTimes(1);
    } finally {
      job.mockRestore();
    }
  }, 40_000);

  it.each(["yaarian_ready", "yaarian_foreground", "yaarian_files"])(
    "closes every other pool when %s fails to close, and the stop fails", async (fail) => {
      const { ended, failure } = await stop("on", fail);
      expect(failure).toBe(`${fail} did not close`);
      expect(ended).toEqual(WITH_FILES.filter((name) => name !== fail));
    }, 40_000);
});
