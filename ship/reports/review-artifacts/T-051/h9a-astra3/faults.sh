#!/bin/bash
set -eu
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t051h9a_a3_test
export YAARIAN_TEST_DATABASE=yaarian_t051h9a_a3_test
export YAARIAN_DB_TESTS=1
export DEPLOY_ENV=test
export NO_COLOR=1
cd data/h9a-astra3
flock -w 7000 /tmp/yaarian-tests-b.lock node --import tsx starts.ts > starts.log 2>&1
flock -w 7000 /tmp/yaarian-tests-b.lock node_modules/.bin/vitest run --maxWorkers=2 src/staff/waiting-process.test.ts --reporter=verbose > control.log 2>&1
python3 mutate.py > mutants.log 2>&1
