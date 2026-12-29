#!/bin/bash
set -uo pipefail
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/projects/yaarian/services/backend || exit 2
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r5a_test /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/projects/yaarian/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/t052-s7r5-a/barriers.config.mjs s7-cases.test.ts 2>&1 | tee /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/t052-s7r5-a/barriers.log
