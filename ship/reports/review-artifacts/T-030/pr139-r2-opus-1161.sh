#!/bin/bash
# F-T-030-1161 (Opus round 2, PR #139 at 8610050). Run from projects/yaarian/services/backend with shared built and the
# local compose stack up. A consent write in flight holds the era row FOR SHARE (readServingEra, the D-180 fence wired in
# the fix pass); a startup whose CONSENT_ERA EQUALS the stored era (no barrier needed) still takes FOR UPDATE on that row,
# so it waits and fails with consent_era_blocked once the lock wait expires (5 s in production; 300 ms here).
# Expected (README "CONSENT_ERA equal to the stored era: the server starts and serves"): {"era":1,"reset":false}.
# Observed at 8610050: EraBarrierBlocked consent_era_blocked cause=55P03.
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 ../../node_modules/.bin/tsx --input-type=module -e '
import { isolatedDatabase } from "./src/test-db.ts";
import { enforceEraBarrier, readServingEra } from "./src/consent/era.ts";
const db = await isolatedDatabase();
const c = await db.pool.connect();
try {
  await c.query("BEGIN"); await readServingEra(c, 1);
  const r = await enforceEraBarrier(db.pool, 1, { lockTimeoutMs: 300 })
    .then(x => JSON.stringify(x), e => `${e.constructor.name} ${e.message} cause=${e.cause?.code}`);
  console.log(r);
  if (r !== "{\"era\":1,\"reset\":false}") process.exitCode = 1;
} finally { await c.query("ROLLBACK"); c.release(); await db.close(); }'
