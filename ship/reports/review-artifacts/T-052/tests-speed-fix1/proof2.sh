#!/bin/bash
# The lock test again, after the release count fix. One run at a time.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052sp_test
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2
V="$S/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose"
LOCK=(src/calls-keyed-lockcall.test.ts -t "completes at its own commit")
cd "$S/new/projects/yaarian/services/backend"
PLANT= $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/g02-control-new.log 2>&1
PLANT=waitFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/g03-waitFirst-new.log 2>&1
PLANT=waitAlways $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/g04-waitAlways-new.log 2>&1
PLANT=lockRow $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/g05-lockRow-new.log 2>&1
PLANT=lockMint $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/g06-lockMint-new.log 2>&1
PLANT=slowMint $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/g07-slowMint-new.log 2>&1
PLANT=slowV $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/g08-slowV-new.log 2>&1
cd "$S"
grep -H -E "Tests +[0-9]|AssertionError|^Error|❯ src/calls" g0*.log
