#!/bin/bash
# From projects/yaarian/services/backend with shared built and local compose running.
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 node --import tsx --input-type=module <<'JS'
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { isolatedDatabase } from "./src/test-db.ts";
const db = await isolatedDatabase();
const held = [];
try {
  for (const sql of ["SELECT era FROM consent_era FOR SHARE", "LOCK TABLE friendships IN ROW SHARE MODE", "LOCK TABLE consents IN ROW EXCLUSIVE MODE"]) {
    const c = await db.pool.connect();
    held.push(c);
    await c.query("BEGIN");
    await c.query(sql);
  }
  const child = spawn(process.execPath, ["--import","tsx","src/index.ts"], {
    env: {...process.env, DATABASE_URL:db.config.DATABASE_URL, CONSENT_ERA:"2", PORT:"0"}, timeout:16000
  });
  let output = "";
  child.stderr.on("data", chunk => output += chunk);
  const done = new Promise(resolve => child.on("close",resolve));
  const start = Date.now();
  for (const [i,c] of held.entries()) {
    while (!(await c.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount) {
      if (Date.now()-start > 9500) throw Error("wait not observed");
      await delay(50);
    }
    console.log("blocked on",i,Date.now()-start);
    if (i < 2) { await delay(3400); await c.query("COMMIT"); }
  }
  const code = await done;
  console.log({code,output,ms:Date.now()-start});
  assert.equal(code,1);
  assert.equal((await db.pool.query("SELECT era FROM consent_era")).rows[0].era,"1");
  assert.equal(output,"consent_era_blocked\n");
} finally {
  for (const c of held) { await c.query("ROLLBACK"); c.release(); }
  await db.close();
}
JS
