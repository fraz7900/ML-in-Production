// PR #139 round-3 reproductions as tests, committed failing on 73185e0 (narrow pass 3, D-190):
//   F-T-030-1141 (Astra, pr139-r3-astra-1141-writers.sh): several consent writers holding the era row FOR SHARE in turn.
//     Postgres re-arms lock_timeout for each holder it waits on, so the barrier's wait outlasts the budget and Fastify's
//     10 s onReady deadline prints startup_failed.
//   F-T-030-1401 (Astra, pr139-r3-astra-1401.sh): an ACCESS EXCLUSIVE lock on consent_era during the first, lock-free
//     read must give consent_era_blocked within the budget, not startup_failed.
//   F-T-030-1421 (Opus, pr139-r3-opus-plainread.sh): the same plain read at the equal era waits outside the budget.
// The scripts' logic is kept. Changes for vitest: the setup and teardown moved into hooks, and the 1141 loop stops
// watching once the barrier has given up.
import { spawn, type ChildProcess } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { enforceEraBarrier, readServingEra } from "./consent/era.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;

const FASTIFY_HOOK_TIMEOUT_MS = 10_000;

function startExecutable(suite: Suite) {
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    env: { ...process.env, DEPLOY_ENV: "test", DATABASE_URL: suite.config.DATABASE_URL, REDIS_URL: suite.config.REDIS_URL,
      CONSENT_ERA: "2", PORT: "0" },
    timeout: 30_000,
  });
  let output = "";
  child.stderr.on("data", chunk => { output += String(chunk); });
  const done = new Promise<number | null>(resolve => child.on("close", resolve));
  return { child, done, output: () => output };
}

const running = (child: ChildProcess) => child.exitCode === null && child.signalCode === null;

/** Returns when a backend waits for a lock of `connection`, or the child has ended (its `timeout` ends a hang). */
async function untilBlocking(connection: PoolClient, child: ChildProcess) {
  while (running(child) && !(await connection.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount) {
    await delay(40);
  }
}

describe.skipIf(skipDbTests)("PR #139 round-3 reproductions (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 40_000 }, () => {
  let suite: Suite;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);

  it("1141: three consent writers holding the era row in turn still end in consent_era_blocked inside Fastify's deadline", async () => {
    const held: PoolClient[] = [];
    try {
      for (let index = 0; index < 3; index += 1) {
        const connection = await suite.pool.connect();
        held.push(connection);
        await connection.query("BEGIN");
        await readServingEra(connection, 1);
      }
      const { child, done, output } = startExecutable(suite);
      // Timed from the first lock wait seen: Fastify's deadline does not cover the start of the process and `tsx`.
      const spawned = Date.now();
      let waitingSince: number | undefined;
      for (const [index, connection] of held.entries()) {
        await untilBlocking(connection, child);
        if (!running(child)) break;
        waitingSince ??= Date.now();
        if (index < 2) { await delay(3_400); await connection.query("COMMIT"); }
      }
      const code = await done;
      const elapsed = Date.now() - (waitingSince ?? spawned);
      expect({ code, output: output() }).toEqual({ code: 1, output: "consent_era_blocked\n" });
      expect(elapsed).toBeLessThan(FASTIFY_HOOK_TIMEOUT_MS);
      expect((await suite.pool.query("SELECT era::text FROM consent_era")).rows[0].era).toBe("1");
    } finally {
      for (const connection of held) { await connection.query("ROLLBACK"); connection.release(); }
    }
  });

  it("1401: an exclusive lock on consent_era during the first read gives consent_era_blocked, not startup_failed", async () => {
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
      const spawned = Date.now();
      const { child, done, output } = startExecutable(suite);
      await untilBlocking(holder, child);
      const waitingSince = running(child) ? Date.now() : spawned;
      const code = await done;
      const elapsed = Date.now() - waitingSince;
      expect({ code, output: output() }).toEqual({ code: 1, output: "consent_era_blocked\n" });
      expect(elapsed).toBeLessThan(FASTIFY_HOOK_TIMEOUT_MS);
      expect((await holder.query("SELECT era::text FROM consent_era")).rows[0].era).toBe("1");
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });

  it("1141: the reset statements keep the long statement timeout, not the short one the lock waits got", async () => {
    // A statement trigger makes the first reset DELETE take 3 s. The budget is 1.5 s, so a statement_timeout left at
    // "what the budget had left" (at most 1.75 s) would cancel it with 57014 and report consent_era_blocked.
    const own = await isolatedDatabase();
    try {
      await own.pool.query(`CREATE FUNCTION slow_reset() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(3); RETURN NULL; END $$`);
      await own.pool.query("CREATE TRIGGER slow_reset BEFORE DELETE ON consents FOR EACH STATEMENT EXECUTE FUNCTION slow_reset()");
      const result = await enforceEraBarrier(own.pool, 2, { lockTimeoutMs: 1_500 });
      expect(result).toEqual({ era: 2, reset: true });
    } finally {
      await own.close();
    }
  });

  it("1421: the plain read at the equal era waits inside the budget, not for the lock holder", async () => {
    const budget = 500;
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
      const start = Date.now();
      let settledAt = 0;
      const outcome = enforceEraBarrier(suite.pool, 1, { lockTimeoutMs: budget })
        .then(value => JSON.stringify(value), (error: Error) => error.constructor.name)
        .finally(() => { settledAt = Date.now(); });
      // The lock is held for twice the limit: a read that waits for the holder cannot settle inside it.
      await delay(4_000);
      await holder.query("COMMIT");
      const result = await outcome;
      expect(settledAt - start).toBeLessThan(2_000);
      expect(result).toBe("EraBarrierBlocked");
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  });
});
