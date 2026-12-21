#!/bin/bash
# Run from services/backend with @yaarian/shared built. No changes to shared schemas.
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 node --import tsx --input-type=module <<'JS'
import { isolatedDatabase } from "./src/test-db.ts";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { readServingEra } from "./src/consent/era.ts";
const db = await isolatedDatabase(), held = [];
try {
  for(let i=0;i<3;i++){
    const c = await db.pool.connect();
    held.push(c);
    await c.query("BEGIN");
    await readServingEra(c,1);
  }
  const start = performance.now();
  const child = spawn(process.execPath, ["--import","tsx","src/index.ts"], {
    env:{...process.env,DATABASE_URL:db.config.DATABASE_URL,PORT:"0",CONSENT_ERA:"2"},timeout:16000
  });
  let output = "";
  child.stderr.on("data", chunk => output += chunk);
  const done = once(child,"close");
  for (const [i,c] of held.entries()){
    while (!(await c.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount) {
      if (child.exitCode !== null || performance.now()-start>9500) break;
      await delay(40);
    }
    if(child.exitCode !== null) break;
    console.log("writer",i,"ms",Math.round(performance.now()-start));
    if(i<2){await delay(3400); await c.query("COMMIT");}
  }
  const [code] = await done;
  const elapsed = Math.round(performance.now()-start);
  const era = (await db.pool.query("SELECT era::text FROM consent_era")).rows[0].era;
  console.log({code,output,elapsed,era});
  assert.deepEqual({code,output,era},{code:1,output:"consent_era_blocked\n",era:"1"});
  assert(elapsed < 10000);
} finally {for(const c of held){await c.query("ROLLBACK"); c.release();} await db.close();}
JS
