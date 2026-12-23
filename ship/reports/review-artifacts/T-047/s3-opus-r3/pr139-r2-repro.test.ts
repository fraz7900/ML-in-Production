// PR #139 round-2 reproductions as tests, committed failing on 8610050 (narrow pass 2, D-187):
//   F-T-030-1141 (Astra, pr139-r2-astra-1141.sh): several lock waits that each end just under the 5 s budget.
//   F-T-030-1161 (Opus, pr139-r2-opus-1161.sh): a same-era startup must not wait behind a consent write in flight.
// The scripts' logic is kept. Changes for vitest: the setup and teardown moved into hooks, and the 1141 loop no longer
// insists on observing the wait on the THIRD lock (once the budget is shared the barrier gives up before it gets there).
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { enforceEraBarrier, readServingEra } from "./consent/era.js";
import { CHILD_TIMEOUT_MS, lockWait } from "./pr139-lock-wait.js";
import { expectEraLimitsWithin, recordingPool } from "./recording-pool.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;

describe.skipIf(skipDbTests)("PR #139 round-2 reproductions (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 40_000 }, () => {
  let suite: Suite;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);

  it("1141: successive lock waits, each under 5 s, still end in the fixed code consent_era_blocked and store nothing", async () => {
    const held: PoolClient[] = [];
    try {
      for (const sql of ["SELECT era FROM consent_era FOR SHARE", "LOCK TABLE friendships IN ROW SHARE MODE",
        "LOCK TABLE consents IN ROW EXCLUSIVE MODE"]) {
        const connection = await suite.pool.connect();
        held.push(connection);
        await connection.query("BEGIN");
        await connection.query(sql);
      }
      const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
        env: { ...process.env, DEPLOY_ENV: "test", DATABASE_URL: suite.config.DATABASE_URL, REDIS_URL: suite.config.REDIS_URL,
          CONSENT_ERA: "2", PORT: "0" },
        timeout: CHILD_TIMEOUT_MS,
      });
      let output = "";
      child.stderr.on("data", chunk => { output += String(chunk); });
      const done = new Promise<number | null>(resolve => child.on("close", resolve));
      // Both waits must be seen. Each hold counts from the start of the wait, so a late look does not lengthen it. The
      // first leaves 2.4 s of the 5 s budget to see the second; the two plus a third budget would pass Fastify's 10 s.
      for (const [index, [lock, holdMs]] of ([["the consent_era row", 2_600], ["friendships", 3_500]] as const).entries()) {
        const waited = await lockWait(held[index]!, child);
        expect(waited, `no lock wait seen on ${lock}`).toBeDefined();
        await delay(Math.max(0, holdMs - waited!));
        await held[index]!.query("COMMIT");
        if (index === 0 && process.env.SECOND) await delay(Number(process.env.SECOND));
      }
      const code = await done;
      expect({ code, output }).toEqual({ code: 1, output: "consent_era_blocked\n" });
      expect((await suite.pool.query("SELECT era::text FROM consent_era")).rows[0].era).toBe("1");
    } finally {
      for (const connection of held) { await connection.query("ROLLBACK"); connection.release(); }
    }
  });

  it("1161: a startup whose CONSENT_ERA equals the stored era serves at once, though a consent write holds the era row", async () => {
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
});
