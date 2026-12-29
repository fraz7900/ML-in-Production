#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 2
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r3a_test
exec 9>/tmp/yaarian-tests-b.lock
flock -w 7000 9 || exit 2
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian || exit 2
npm run build -w @yaarian/shared > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/build.log 2>&1 || exit 3
npm run typecheck > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/typecheck.log 2>&1
echo typecheck $?
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 2
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src s7-model s7-worlds s7-cases > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/base.log 2>&1
echo baseline $?
tail -20 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/base.log
