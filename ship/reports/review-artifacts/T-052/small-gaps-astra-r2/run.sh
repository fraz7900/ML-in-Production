#!/usr/bin/env bash
set -euo pipefail
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend
test "$(git rev-parse HEAD)" = bbf8e1e2e6c8d57d475ebf5d136f1e0555557e2b
test -z "$(git status --porcelain)"
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052sga2_test
unset S7_SEED S7_SEEDS
export NO_COLOR=1
flock -w 7000 /tmp/yaarian-tests-a.lock bash -euo pipefail <<'RUN'
cleanup_astra_db() {
  node --input-type=module <<'DROP'
import {Client} from "pg";
const c = new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"});
await c.connect();
try {
  await c.query("DROP DATABASE yaarian_t052sga2_test");
  console.log("yaarian_t052sga2_test remaining:", (await c.query("SELECT 1 FROM pg_database WHERE datname='yaarian_t052sga2_test'")).rowCount);
} finally {await c.end()}
DROP
}
node --input-type=module <<'CREATE'
import {Client} from "pg";
const c = new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"});
await c.connect();
try {await c.query("CREATE DATABASE yaarian_t052sga2_test")} finally {await c.end()}
CREATE
trap cleanup_astra_db EXIT
plain=0
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/s7- --reporter=verbose > ../../../../data/t052-sg-a2/plain.log 2>&1 || plain=$?
tail -12 ../../../../data/t052-sg-a2/plain.log
fault=0
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/s7-cases.test.ts --config ../../../../data/t052-sg-a2/faults.mjs -t 'fault [12] |probe ' --reporter=verbose > ../../../../data/t052-sg-a2/faults.log 2>&1 || fault=$?
tail -12 ../../../../data/t052-sg-a2/faults.log
echo "plain=$plain faults=$fault"
test "$plain" = 0 && test "$fault" = 1
RUN
