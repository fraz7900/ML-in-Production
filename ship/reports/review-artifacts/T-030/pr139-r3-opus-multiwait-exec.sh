#!/bin/bash
# PR #139 round 3 (Opus delta check), F-T-030-1141 at 73185e0, through the executable with the real 5 s budget.
# Three consent writes in flight hold the era row FOR SHARE. Each commits 4.5 s after the barrier starts waiting on it
# (every wait is under the 5 s budget). Contract (D-187 brief, README "Restoring from a backup"): exit 1 with exactly
# "consent_era_blocked\n", era unchanged, inside Fastify's 10 s startup deadline. Seen at 73185e0: Fastify's onReady
# deadline expires first and the executable prints "startup_failed".
# Run from projects/yaarian/services/backend with shared built and the local compose stack running (isolated database).
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 node --import tsx --input-type=module <<'JS'
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { isolatedDatabase } from "./src/test-db.ts";
import { readServingEra } from "./src/consent/era.ts";
const suite = await isolatedDatabase();
const held = [];
try {
  for (let i = 0; i < 3; i += 1) {
    const c = await suite.pool.connect();
    held.push(c);
    await c.query("BEGIN");
    await readServingEra(c, 1);
  }
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    env: { ...process.env, DEPLOY_ENV: "test", DATABASE_URL: suite.config.DATABASE_URL, REDIS_URL: suite.config.REDIS_URL,
      CONSENT_ERA: "2", PORT: "0" },
    timeout: 25_000,
  });
  let output = "";
  child.stderr.on("data", chunk => { output += String(chunk); });
  let exited = false;
  const done = new Promise(resolve => child.on("close", code => { exited = true; resolve(code); }));
  const start = Date.now();
  const open = new Set(held);
  while (open.size && !exited && Date.now() - start < 20_000) {
    for (const c of [...open]) {
      if ((await c.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount) {
        console.log("barrier waits on a holder at", Date.now() - start, "ms");
        await delay(4_500);
        await c.query("COMMIT");
        open.delete(c);
      }
    }
    await delay(50);
  }
  const code = await done;
  const era = (await suite.pool.query("SELECT era::text FROM consent_era")).rows[0].era;
  console.log(JSON.stringify({ code, output, ms: Date.now() - start, era }));
  if (code === 1 && output === "consent_era_blocked\n" && era === "1") console.log("PASS");
  else { console.log("FAIL: expected exit 1 with exactly consent_era_blocked and era 1"); process.exitCode = 1; }
} finally {
  for (const c of held) { await c.query("ROLLBACK").catch(() => {}); c.release(); }
  await suite.close();
}
JS
