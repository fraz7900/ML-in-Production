#!/bin/bash
# PR #139 round 3 (Opus delta check), F-T-030-1141 at 73185e0: no hand-timed holders needed. Two writer loops imitate
# a stale process's consent writes (each BEGIN; readServingEra FOR SHARE; 300 ms; COMMIT), overlapping. New FOR SHARE
# lockers join the row's multixact while the barrier's FOR UPDATE waits, and each member wait is far under lock_timeout,
# so the one statement never times out. Writers stop after 6 s. Expected (1141): EraBarrierBlocked at about the 1 s
# budget. Seen at 73185e0: the barrier waits as long as the writers keep coming (bounded only by the 60 s statement cap).
# Run from projects/yaarian/services/backend with shared built and the local compose stack running (isolated database).
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 node --import tsx --input-type=module <<'JS'
import { setTimeout as delay } from "node:timers/promises";
import { isolatedDatabase } from "./src/test-db.ts";
import { enforceEraBarrier, readServingEra } from "./src/consent/era.ts";
const BUDGET = 1_000;
const WRITERS_FOR_MS = 6_000;
const suite = await isolatedDatabase();
let writes = 0;
let refusedWrites = 0;
try {
  const start = Date.now();
  const writer = async (offset) => {
    const c = await suite.pool.connect();
    try {
      await delay(offset);
      while (Date.now() - start < WRITERS_FOR_MS) {
        await c.query("BEGIN");
        try { await readServingEra(c, 1); writes += 1; } catch { refusedWrites += 1; }
        await delay(300);
        await c.query("COMMIT").catch(() => c.query("ROLLBACK"));
      }
    } finally { c.release(); }
  };
  const writers = [writer(0), writer(150)];
  await delay(50);
  const barrierStart = Date.now();
  const result = await enforceEraBarrier(suite.pool, 2, { lockTimeoutMs: BUDGET })
    .then(v => ({ ok: v }), e => ({ error: e.constructor.name, cause: e.cause?.code ?? e.cause?.message }));
  const elapsed = Date.now() - barrierStart;
  await Promise.all(writers);
  console.log(JSON.stringify({ budget: BUDGET, elapsed, result, writes, refusedWrites }));
  if (elapsed > BUDGET + 350) { console.log("FAIL: the barrier overran its one lock budget"); process.exitCode = 1; }
  else console.log("PASS");
} finally {
  await suite.close();
}
JS
