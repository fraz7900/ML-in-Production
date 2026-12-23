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
import { judgedRounds } from "./judged-rounds.js";
import { CHILD_TIMEOUT_MS, holdTwoWaits, lockWait, running } from "./pr139-lock-wait.js";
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

  it("1141: three consent writers holding the era row in turn still end in consent_era_blocked inside Fastify's deadline", () =>
    judgedRounds(async () => {
      const held: PoolClient[] = [];
      try {
        for (let index = 0; index < 3; index += 1) {
          const connection = await suite.pool.connect();
          held.push(connection);
          await connection.query("BEGIN");
          await readServingEra(connection, 1);
        }
        const { child, done, output } = startExecutable(suite);
        // As in round 2: the first two waits must be seen. With the 5 s budget the third wait cannot be required.
        const { seen, began, late } = await holdTwoWaits(held[0]!, held[1]!, () => running(child));
        const code = await done;
        // Timed from the first lock wait: Fastify's deadline does not cover the start of the process and `tsx`.
        const elapsed = Date.now() - began;
        const era = (await suite.pool.query<{ era: string }>("SELECT era::text FROM consent_era")).rows[0]!.era;
        return {
          late,
          // The third writer never lets go, so a correct server never serves and never writes the era.
          never: () => { expect({ served: code === 0, era }).toEqual({ served: false, era: "1" }); },
          inTime: () => {
            expect(seen, "no lock wait seen on [holder 1, holder 2] of the consent_era row").toEqual([true, true]);
            expect({ code, output: output() }).toEqual({ code: 1, output: "consent_era_blocked\n" });
            expect(elapsed).toBeLessThan(FASTIFY_HOOK_TIMEOUT_MS);
          },
        };
      } finally {
        for (const connection of held) { await connection.query("ROLLBACK"); connection.release(); }
      }
    }), 100_000);

  it("1401: an exclusive lock on consent_era during the first read gives consent_era_blocked, not startup_failed", async () => {
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
      const { child, done, output } = startExecutable(suite);
      const waited = await lockWait(holder, () => running(child));
      expect(waited, "no lock wait seen on consent_era").toBeDefined();
      const waitingSince = Date.now() - waited!;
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
      const recorded = recordingPool(own.pool);
      const result = await enforceEraBarrier(recorded.pool, 2, { lockTimeoutMs: 1_500 });
      expect(result).toEqual({ era: 2, reset: true });
      expectEraLimitsWithin(recorded.checkouts, 1_500);
    } finally {
      await own.close();
    }
  });

  it("1421: the plain read at the equal era waits inside the budget, not for the lock holder", async () => {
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
});
