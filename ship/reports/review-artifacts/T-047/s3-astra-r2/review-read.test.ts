import { enforceEraBarrier as extra } from './consent/era-extra.js';
import { enforceEraBarrier as old } from './consent/era-old.js';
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

  it("enforceEraBarrier 1421: the plain read at the equal era waits inside the budget, not for the lock holder", async () => {
    const budget = 2_000;
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
      const start = Date.now();
      let settledAt = 0;
      const recorded = recordingPool(suite.pool);
      const outcome = enforceEraBarrier(recorded.pool, 1, { lockTimeoutMs: budget })
        .then(value => JSON.stringify(value), (error: Error) => error.constructor.name)
        .finally(() => { settledAt = Date.now(); });
      // The lock is held well past the limit: a read that waits for the holder cannot settle inside it. The limit is
      // under two budgets.
      await delay(5_500);
      await holder.query("COMMIT");
      const result = await outcome;
      expect(settledAt - start).toBeLessThan(3_500);
      expect(result).toBe("EraBarrierBlocked");
      // The limit above only shows that it ends: an extra second shows in what the read was given.
      expectEraLimitsWithin(recorded.checkouts, budget);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  });

  it("extra 1421: the plain read at the equal era waits inside the budget, not for the lock holder", async () => {
    const budget = 2_000;
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
      const start = Date.now();
      let settledAt = 0;
      const recorded = recordingPool(suite.pool);
      const outcome = extra(recorded.pool, 1, { lockTimeoutMs: budget })
        .then(value => JSON.stringify(value), (error: Error) => error.constructor.name)
        .finally(() => { settledAt = Date.now(); });
      // The lock is held well past the limit: a read that waits for the holder cannot settle inside it. The limit is
      // under two budgets.
      await delay(5_500);
      await holder.query("COMMIT");
      const result = await outcome;
      expect(settledAt - start).toBeLessThan(3_500);
      expect(result).toBe("EraBarrierBlocked");
      // The limit above only shows that it ends: an extra second shows in what the read was given.
      expectEraLimitsWithin(recorded.checkouts, budget);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  });

  it("old 1421: the plain read at the equal era waits inside the budget, not for the lock holder", async () => {
    const budget = 2_000;
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
      const start = Date.now();
      let settledAt = 0;
      const recorded = recordingPool(suite.pool);
      const outcome = old(recorded.pool, 1, { lockTimeoutMs: budget })
        .then(value => JSON.stringify(value), (error: Error) => error.constructor.name)
        .finally(() => { settledAt = Date.now(); });
      // The lock is held well past the limit: a read that waits for the holder cannot settle inside it. The limit is
      // under two budgets.
      await delay(5_500);
      await holder.query("COMMIT");
      const result = await outcome;
      expect(settledAt - start).toBeLessThan(3_500);
      expect(result).toBe("EraBarrierBlocked");
      // The limit above only shows that it ends: an extra second shows in what the read was given.
      expectEraLimitsWithin(recorded.checkouts, budget);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  });

  it("extraLate 1421: the plain read at the equal era waits inside the budget, not for the lock holder", async () => {
    const budget = 2_000;
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
      const start = Date.now();
      let settledAt = 0;
      const recorded = recordingPool(new Proxy(suite.pool, { get(target, prop) {
        if (prop === "connect") return async () => { await delay(1100); return target.connect(); };
        return Reflect.get(target, prop);
      }}));
      const outcome = extra(recorded.pool, 1, { lockTimeoutMs: budget })
        .then(value => JSON.stringify(value), (error: Error) => error.constructor.name)
        .finally(() => { settledAt = Date.now(); });
      // The lock is held well past the limit: a read that waits for the holder cannot settle inside it. The limit is
      // under two budgets.
      await delay(5_500);
      await holder.query("COMMIT");
      const result = await outcome;
      expect(settledAt - start).toBeLessThan(3_500);
      expect(result).toBe("EraBarrierBlocked");
      // The limit above only shows that it ends: an extra second shows in what the read was given.
      expectEraLimitsWithin(recorded.checkouts, budget);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  });

  it("cleanLate 1421: the plain read at the equal era waits inside the budget, not for the lock holder", async () => {
    const budget = 2_000;
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
      const start = Date.now();
      let settledAt = 0;
      const recorded = recordingPool(new Proxy(suite.pool, { get(target, prop) {
        if (prop === "connect") return async () => { await delay(1100); return target.connect(); };
        return Reflect.get(target, prop);
      }}));
      const outcome = enforceEraBarrier(recorded.pool, 1, { lockTimeoutMs: budget })
        .then(value => JSON.stringify(value), (error: Error) => error.constructor.name)
        .finally(() => { settledAt = Date.now(); });
      // The lock is held well past the limit: a read that waits for the holder cannot settle inside it. The limit is
      // under two budgets.
      await delay(5_500);
      await holder.query("COMMIT");
      const result = await outcome;
      expect(settledAt - start).toBeLessThan(3_500);
      expect(result).toBe("EraBarrierBlocked");
      // The limit above only shows that it ends: an extra second shows in what the read was given.
      expectEraLimitsWithin(recorded.checkouts, budget);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  });
});
