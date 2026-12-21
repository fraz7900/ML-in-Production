#!/bin/bash
# From services/backend with shared built. Two ordinary concurrent consent writers.
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 node --import tsx --input-type=module <<'JS'
import { isolatedDatabase } from "./src/test-db.ts";
import { enforceEraBarrier,readServingEra,EraBarrierBlocked } from "./src/consent/era.ts";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
const db = await isolatedDatabase(), held = [await db.pool.connect(),await db.pool.connect()];
try {
  for (const c of held) {
    await c.query("BEGIN");
    await readServingEra(c,1);
  }
  for (const ms of [0,0.1,1]) {
    await assert.rejects(enforceEraBarrier(db.pool,2,{lockTimeoutMs:ms}),EraBarrierBlocked);
  }
  const start = performance.now();
  const result = enforceEraBarrier(db.pool,2).catch(e=>e);
  await delay(3400);
  await held[0].query("COMMIT");
  await delay(3000);
  await held[1].query("COMMIT");
  const outcome = await result;
  const era = (await db.pool.query("SELECT era::text FROM consent_era")).rows[0].era;
  console.log({outcome,elapsed:Math.round(performance.now()-start),era});
  assert.equal(era,"1");
  assert(outcome instanceof EraBarrierBlocked);
} finally {for (const c of held) {await c.query("ROLLBACK"); c.release();} await db.close();}
JS
