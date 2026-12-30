#!/bin/bash
set -eu
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t051h9a_a2_test
export YAARIAN_TEST_DATABASE=yaarian_t051h9a_a2_test
export YAARIAN_DB_TESTS=1
export DEPLOY_ENV=test
cmp projects/yaarian/services/backend/src/staff/urgent.ts data/h9a-astra2/src/staff/urgent.ts
cmp projects/yaarian/services/backend/src/staff/waiting.ts data/h9a-astra2/src/staff/waiting.ts
cd data/h9a-astra2
flock -w 7000 /tmp/yaarian-tests-b.lock node_modules/.bin/vitest run src/staff/waiting-output.test.ts src/staff/waiting-review.test.ts --maxWorkers=2 > verified.log 2>&1
cd ../../projects/yaarian/services/backend
node ../../../../data/h9a-astra2/database.mjs > ../../../../data/h9a-astra2/database.log
python3 /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h9a-astra/full-pipe.py
echo full-pipe-passed
