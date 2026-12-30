#!/bin/bash
set -eu
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052sga_test
flock -w 7000 /tmp/yaarian-tests-a.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/s7-cases.test.ts --config ../../../../data/t052-sg-a/lease.config.mjs -t 'Astra returns' > ../../../../data/t052-sg-a/lease.log 2>&1
