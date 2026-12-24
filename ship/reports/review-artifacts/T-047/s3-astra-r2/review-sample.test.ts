import { enforceEraBarrier as extra } from './consent/era-extra.js';
import { enforceEraBarrier as old } from './consent/era-old.js';
import { enforceEraBarrier as rowLock } from './consent/era-lock.js';
// PR #139 round-3 reproductions as tests, committed failing on 73185e0 (narrow pass 3, D-190):
//   F-T-030-1141 (Astra, pr139-r3-astra-1141-writers.sh): several consent writers holding the era row FOR SHARE in turn.
//     Postgres re-arms lock_timeout for each holder it waits on, so the barrier's wait outlasts the budget and Fastify's
//     10 s onReady deadline prints startup_failed.
//   F-T-030-1401 (Astra, pr139-r3-astra-1401.sh): an ACCESS EXCLUSIVE lock on consent_era during the first, lock-free
//     read must give consent_era_blocked within the budget, not startup_failed.
//   F-T-030-1421 (Opus, pr139-r3-opus-plainread.sh): the same plain read at the equal era waits outside the budget.
// The scripts' logic is kept. Changes for vitest: the setup and teardown moved into hooks, and the 1141 loop stops
// watching once the barrier has given up.
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { enforceEraBarrier, readServingEra } from "./consent/era.js";
import { CHILD_TIMEOUT_MS, lockWait, running } from "./pr139-lock-wait.js";
import { expectEraLimitsWithin, recordingPool } from "./recording-pool.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;

const FASTIFY_HOOK_TIMEOUT_MS = 10_000;

function startExecutable(suite: Suite) {
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    env: { ...process.env, DEPLOY_ENV: "test", DATABASE_URL: suite.config.DATABASE_URL, REDIS_URL: suite.config.REDIS_URL,
      CONSENT_ERA: "2", PORT: "0" },
    timeout: CHILD_TIMEOUT_MS,
  });
  let output = "";
  child.stderr.on("data", chunk => { output += String(chunk); });
  const done = new Promise<number | null>(resolve => child.on("close", resolve));
  return { child, done, output: () => output };
}

describe.skipIf(skipDbTests)("PR #139 round-3 reproductions (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 40_000 }, () => {
  let suite: Suite;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);

  it("enforceEraBarrier 1161: a startup whose CONSENT_ERA equals the stored era serves at once, though a consent write holds the era row", async () => {
    const connection = await suite.pool.connect();
    try {
      await connection.query("BEGIN");
      await readServingEra(connection, 1);
      // The row stays held, so a barrier that waits for it fails at any budget; 5 s is room for a slow connection.
      const recorded = recordingPool(suite.pool);
      const result = await enforceEraBarrier(recorded.pool, 1, { lockTimeoutMs: 5_000 })
        .then(value => JSON.stringify(value), (error: Error & { cause?: { code?: string } }) =>
          `${error.constructor.name} ${error.message} cause=${error.cause?.code}`);
      expect(result).toBe(JSON.stringify({ era: 1, reset: false }));
      expectEraLimitsWithin(recorded.checkouts, 5_000);
    } finally {
      await connection.query("ROLLBACK");
      connection.release();
    }
  });

  it("rowLock 1161: a startup whose CONSENT_ERA equals the stored era serves at once, though a consent write holds the era row", async () => {
    const connection = await suite.pool.connect();
    try {
      await connection.query("BEGIN");
      await readServingEra(connection, 1);
      // The row stays held, so a barrier that waits for it fails at any budget; 5 s is room for a slow connection.
      const recorded = recordingPool(suite.pool);
      const result = await rowLock(recorded.pool, 1, { lockTimeoutMs: 5_000 })
        .then(value => JSON.stringify(value), (error: Error & { cause?: { code?: string } }) =>
          `${error.constructor.name} ${error.message} cause=${error.cause?.code}`);
      expect(result).toBe(JSON.stringify({ era: 1, reset: false }));
      expectEraLimitsWithin(recorded.checkouts, 5_000);
    } finally {
      await connection.query("ROLLBACK");
      connection.release();
    }
  });

  it("extra 1161: a startup whose CONSENT_ERA equals the stored era serves at once, though a consent write holds the era row", async () => {
    const connection = await suite.pool.connect();
    try {
      await connection.query("BEGIN");
      await readServingEra(connection, 1);
      // The row stays held, so a barrier that waits for it fails at any budget; 5 s is room for a slow connection.
      const recorded = recordingPool(suite.pool);
      const result = await extra(recorded.pool, 1, { lockTimeoutMs: 5_000 })
        .then(value => JSON.stringify(value), (error: Error & { cause?: { code?: string } }) =>
          `${error.constructor.name} ${error.message} cause=${error.cause?.code}`);
      expect(result).toBe(JSON.stringify({ era: 1, reset: false }));
      expectEraLimitsWithin(recorded.checkouts, 5_000);
    } finally {
      await connection.query("ROLLBACK");
      connection.release();
    }
  });
  it("enforceEraBarrier 1141: the reset statements keep the long statement timeout, not the short one the lock waits got", async () => {
    // A statement trigger makes the first reset DELETE take 3 s. The budget is 1.5 s, so a statement_timeout left at
    // "what the budget had left" (at most 1.75 s) would cancel it with 57014 and report consent_era_blocked.
    const own = await isolatedDatabase();
    try {
      await own.pool.query(`CREATE FUNCTION slow_reset() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(3); RETURN NULL; END $$`);
      await own.pool.query("CREATE TRIGGER slow_reset BEFORE DELETE ON consents FOR EACH STATEMENT EXECUTE FUNCTION slow_reset()");
      const recorded = recordingPool(own.pool);
      const result = await enforceEraBarrier(recorded.pool, 2, { lockTimeoutMs: 1_500 });
      expect(result).toEqual({ era: 2, reset: true });
      expectEraLimitsWithin(recorded.checkouts, 1_500);
    } finally {
      await own.close();
    }
  });


  it("old 1141: the reset statements keep the long statement timeout, not the short one the lock waits got", async () => {
    // A statement trigger makes the first reset DELETE take 3 s. The budget is 1.5 s, so a statement_timeout left at
    // "what the budget had left" (at most 1.75 s) would cancel it with 57014 and report consent_era_blocked.
    const own = await isolatedDatabase();
    try {
      await own.pool.query(`CREATE FUNCTION slow_reset() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(3); RETURN NULL; END $$`);
      await own.pool.query("CREATE TRIGGER slow_reset BEFORE DELETE ON consents FOR EACH STATEMENT EXECUTE FUNCTION slow_reset()");
      const recorded = recordingPool(own.pool);
      const result = await old(recorded.pool, 2, { lockTimeoutMs: 1_500 });
      expect(result).toEqual({ era: 2, reset: true });
      expectEraLimitsWithin(recorded.checkouts, 1_500);
    } finally {
      await own.close();
    }
  });


  it("extra 1141: the reset statements keep the long statement timeout, not the short one the lock waits got", async () => {
    // A statement trigger makes the first reset DELETE take 3 s. The budget is 1.5 s, so a statement_timeout left at
    // "what the budget had left" (at most 1.75 s) would cancel it with 57014 and report consent_era_blocked.
    const own = await isolatedDatabase();
    try {
      await own.pool.query(`CREATE FUNCTION slow_reset() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(3); RETURN NULL; END $$`);
      await own.pool.query("CREATE TRIGGER slow_reset BEFORE DELETE ON consents FOR EACH STATEMENT EXECUTE FUNCTION slow_reset()");
      const recorded = recordingPool(own.pool);
      const result = await extra(recorded.pool, 2, { lockTimeoutMs: 1_500 });
      expect(result).toEqual({ era: 2, reset: true });
      expectEraLimitsWithin(recorded.checkouts, 1_500);
    } finally {
      await own.close();
    }
  });

});
