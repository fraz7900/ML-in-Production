#!/bin/bash
set -eu
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t051h9a_a2_test
export YAARIAN_TEST_DATABASE=yaarian_t051h9a_a2_test
export YAARIAN_DB_TESTS=1
export DEPLOY_ENV=test
cd projects/yaarian/services/backend
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run src/staff --maxWorkers=2 > ../../../../data/h9a-astra2/staff.log 2>&1
node --input-type=module -e "import {Pool} from 'pg'; import {migrate} from './dist/db.js'; const pool = new Pool({connectionString: process.env.DATABASE_URL}); await migrate(pool); await pool.end()"
python3 /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h9a-astra/full-pipe.py
echo full-pipe-passed
cd ../../../../data/h9a-astra2
flock -w 7000 /tmp/yaarian-tests-b.lock node_modules/.bin/vitest run src/staff/waiting-output.test.ts src/staff/waiting-review.test.ts --maxWorkers=2 > originals.log 2>&1
node --import tsx probe.ts > probe.log
node --import tsx compare.ts > compare.log
