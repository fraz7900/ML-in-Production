#!/bin/bash
# PR #139 round 3 (Opus delta check), F-T-030-1141 at 73185e0: the shared budget does not bound ONE lock statement that
# waits on several successive holders. Three consent writes hold the era row FOR SHARE (readServingEra, the fence every
# consent write takes). The barrier's FOR UPDATE then waits on the multixact members one at a time, and PostgreSQL
# applies lock_timeout to each wait separately. Each holder commits 90% of the budget after the barrier starts waiting on
# it. Expected (the 1141 contract): EraBarrierBlocked within about the budget. Seen at 73185e0: the barrier ends at
# about 2.7x the budget.
# Run from projects/yaarian/services/backend with shared built and the local compose stack running (isolated database).
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 node --import tsx --input-type=module <<'JS'
import { setTimeout as delay } from "node:timers/promises";
import { isolatedDatabase } from "./src/test-db.ts";
import { enforceEraBarrier, readServingEra } from "./src/consent/era.ts";
const BUDGET = 1_000;
const suite = await isolatedDatabase();
const held = [];
try {
  for (let i = 0; i < 3; i += 1) {
    const c = await suite.pool.connect();
    held.push(c);
    await c.query("BEGIN");
    await readServingEra(c, 1); // a consent write in flight: era row FOR SHARE
  }
  const start = Date.now();
  const outcome = enforceEraBarrier(suite.pool, 2, { lockTimeoutMs: BUDGET })
    .then(v => ({ ok: v }), e => ({ error: e.constructor.name, cause: e.cause?.code ?? e.cause?.message }));
  let settled; let settledAt; outcome.then(v => { settled = v; settledAt = Date.now(); });
  const open = new Set(held);
  while (open.size && !settled) {
    for (const c of [...open]) {
      if (settled) break;
      if ((await c.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount) {
        console.log("barrier waits on a holder at", Date.now() - start, "ms");
        await delay(BUDGET * 0.9);
        await c.query("COMMIT");
        open.delete(c);
      }
    }
    await delay(20);
  }
  const result = await outcome;
  const elapsed = settledAt - start; // when the barrier settled, not when this loop noticed
  const era = (await suite.pool.query("SELECT era::text FROM consent_era")).rows[0].era;
  console.log(JSON.stringify({ budget: BUDGET, elapsed, result, era }));
  if (elapsed > BUDGET + 350) { console.log("FAIL: the barrier overran its one lock budget"); process.exitCode = 1; }
  else console.log("PASS: the barrier stayed within its budget");
} finally {
  for (const c of held) { await c.query("ROLLBACK").catch(() => {}); c.release(); }
  await suite.close();
}
JS
