#!/bin/bash
# The build test: a control, then a build that fails before the test ever connects. One run at a time.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052sp_test
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2
V="$S/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose"
cd "$S/new/projects/yaarian/services/backend" || exit 1
PLANT= $V src/build.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/b01-control-new.log 2>&1
node "$S/plant.mjs" broken-build
cd "$S/old/projects/yaarian/services/backend" || exit 1
PLANT= $V src/build.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/b02-broken-old.log 2>&1
cd "$S/new/projects/yaarian/services/backend" || exit 1
PLANT= $V src/build.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/b03-broken-new.log 2>&1
cd "$S" || exit 1
grep -H -E "Test Files|Tests +[0-9]|Duration|Error|TS[0-9]{4}" b0*.log
