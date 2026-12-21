#!/bin/bash
# Run from services/backend with @yaarian/shared built. No changes to shared schemas.
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 node --import tsx --input-type=module <<'JS'
import { isolatedDatabase } from "./src/test-db.ts";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { once } from "node:events";
const db = await isolatedDatabase(), c = await db.pool.connect();
try {
  await c.query("BEGIN");
  await c.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
  const start = performance.now();
  const child = spawn(process.execPath, ["--import","tsx","src/index.ts"], {
    env:{...process.env,DATABASE_URL:db.config.DATABASE_URL,PORT:"0",CONSENT_ERA:"2"},timeout:16000
  });
  let output = "";
  child.stderr.on("data", chunk => output += chunk);
  const [code] = await once(child,"close");
  const elapsed = Math.round(performance.now()-start);
  const era = (await c.query("SELECT era::text FROM consent_era")).rows[0].era;
  console.log({code,output,elapsed,era});
  assert.deepEqual({code,output,era},{code:1,output:"consent_era_blocked\n",era:"1"});
  assert(elapsed < 10000);
} finally {await c.query("ROLLBACK"); c.release(); await db.close();}
JS
