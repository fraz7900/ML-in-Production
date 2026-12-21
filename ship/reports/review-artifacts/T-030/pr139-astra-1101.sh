#!/bin/bash
# Run from projects/yaarian/services/backend with shared built and the local compose stack running.
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 node --import tsx --input-type=module <<'JS'
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { isolatedDatabase } from "./src/test-db.ts";
import { enforceEraBarrier } from "./src/consent/era.ts";
const suite = await isolatedDatabase();
try {
  await enforceEraBarrier(suite.pool, 5);
  await assert.rejects(enforceEraBarrier(suite.pool, 4), /consent_era_behind/);
  const run = spawnSync(process.execPath, ["--import", "tsx", "src/index.ts"], {
    encoding: "utf8", timeout: 15000,
    env: { ...process.env, DATABASE_URL: suite.config.DATABASE_URL, CONSENT_ERA: "4" }
  });
  assert.equal(run.status, 1);
  assert.equal((await suite.pool.query("SELECT era FROM consent_era")).rows[0].era, "5");
  assert.match(run.stdout + run.stderr, /consent_era_behind/, "README restore step 4");
} finally { await suite.close(); }
JS
