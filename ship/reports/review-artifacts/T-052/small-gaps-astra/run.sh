#!/bin/bash
set -eu
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus
test "$(git rev-parse HEAD)" = bf3f171f41a5568633bce658d85212eba3e6f3f1
git diff --exit-code HEAD
cd projects/yaarian
if [ ! -f packages/shared/dist/index.js ]; then
  flock -w 7000 /tmp/yaarian-tests-a.lock npm run build -w @yaarian/shared
fi
cd services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052sga_test
exec 9>/tmp/yaarian-tests-a.lock
flock -w 7000 9
cleanup() {
  node --input-type=module -e 'import { Client } from "pg";
    const c=new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"});
    await c.connect();
    try { await c.query("DROP DATABASE IF EXISTS yaarian_t052sga_test");
      console.log("remaining database count", (await c.query("SELECT 1 FROM pg_database WHERE datname = $1", ["yaarian_t052sga_test"])).rowCount);
    } finally {await c.end()}'
}
trap cleanup EXIT
headstatus=0
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/files-switch.test.ts src/safety/erase/s7- --reporter verbose > ../../../../data/t052-sg-a/head.log 2>&1 || headstatus=$?
tail -12 ../../../../data/t052-sg-a/head.log
faultstatus=0
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/files-switch.test.ts src/safety/erase/s7-cases.test.ts src/safety/erase/s7-model.test.ts --config ../../../../data/t052-sg-a/faults.config.mjs -t 'Astra|never starts|says one word|seed 1 keeps' --reporter verbose > ../../../../data/t052-sg-a/faults.log 2>&1 || faultstatus=$?
tail -12 ../../../../data/t052-sg-a/faults.log
echo "head=$headstatus faults=$faultstatus (expected 0 and 1)"
test "$headstatus" = 0 && test "$faultstatus" = 1
