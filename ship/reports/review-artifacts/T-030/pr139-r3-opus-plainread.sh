#!/bin/bash
# PR #139 round 3 (Opus delta check), new MINOR F-T-030-1421 at 73185e0: the lock-free era read (F-T-030-1161 fix) runs
# before the budget and outside the error mapper, with no lock_timeout. A plain SELECT still takes ACCESS SHARE on
# consent_era, so it waits behind any ACCESS EXCLUSIVE holder (a migration from another process, ALTER, VACUUM FULL,
# an operator's LOCK TABLE). Here another session holds consent_era ACCESS EXCLUSIVE for 3 s and the barrier is given a
# 500 ms budget at the equal era. Expected (README "takes no lock ... at once"; 1141 "one budget"): settle within about
# the budget, or EraBarrierBlocked. Seen at 73185e0: it waits the full 3 s (up to the pool's 12 s statement_timeout,
# past Fastify's 10 s, which then prints startup_failed).
# Run from projects/yaarian/services/backend with shared built and the local compose stack running (isolated database).
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 node --import tsx --input-type=module <<'JS'
import { setTimeout as delay } from "node:timers/promises";
import { isolatedDatabase } from "./src/test-db.ts";
import { enforceEraBarrier } from "./src/consent/era.ts";
const BUDGET = 500;
const HOLD = 3_000;
const suite = await isolatedDatabase();
const holder = await suite.pool.connect();
try {
  await holder.query("BEGIN");
  await holder.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
  const start = Date.now();
  const outcome = enforceEraBarrier(suite.pool, 1, { lockTimeoutMs: BUDGET })
    .then(v => ({ ok: v }), e => ({ error: e.constructor.name, code: e.code }));
  let settledAt; outcome.then(() => { settledAt = Date.now(); });
  await delay(HOLD);
  await holder.query("COMMIT");
  const result = await outcome;
  const elapsed = settledAt - start;
  console.log(JSON.stringify({ budget: BUDGET, hold: HOLD, elapsed, result }));
  if (elapsed > BUDGET + 350) { console.log("FAIL: the lock-free read waited outside the budget"); process.exitCode = 1; }
  else console.log("PASS");
} finally {
  await holder.query("ROLLBACK").catch(() => {});
  holder.release();
  await suite.close();
}
JS
