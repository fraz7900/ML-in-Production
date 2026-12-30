#!/bin/bash
set -eu
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t051h9a_a3_test
export YAARIAN_TEST_DATABASE=yaarian_t051h9a_a3_test
export YAARIAN_DB_TESTS=1
export DEPLOY_ENV=test
export NO_COLOR=1
cd projects/yaarian/services/backend
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/tsc -p tsconfig.build.json
flock -w 7000 /tmp/yaarian-tests-b.lock node /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h9a-opus2/five.ts > ../../../../data/h9a-astra3/five.log 2>&1
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --maxWorkers 2 src/staff --reporter=verbose > ../../../../data/h9a-astra3/staff.log 2>&1
