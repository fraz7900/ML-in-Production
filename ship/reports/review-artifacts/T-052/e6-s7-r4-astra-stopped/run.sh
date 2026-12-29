#!/bin/bash
# Run from this detached worktree. Each invocation holds slot b for only one group.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian || exit 1
exec 9>/tmp/yaarian-tests-b.lock
flock -w 7000 9 || exit 1
date -u
if [ "$1" = base ]; then
  npm run build -w @yaarian/shared > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a/build.log 2>&1 || exit 1
  npm run typecheck > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a/typecheck.log 2>&1
  echo typecheck "$?"
fi
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 1
case "$1" in
base)
  env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r4a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/s7-model.test.ts src/safety/erase/s7-worlds.test.ts src/safety/erase/s7-cases.test.ts --reporter=verbose > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a/base.log 2>&1
  echo base "$?"
  tail -9 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a/base.log
;;
stories)
  env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r4a_test FAULTS=old_doError,doError,old_missing,missing,pending,used,chain,batch,old_concurrent,concurrent,serial,success,idle,audit,noGuc,extraClock,extraApp ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a/faults.config.mjs -t 'audit|empties the opener|keeps the mark no|does not put the chat off' --reporter=verbose > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a/stories.log 2>&1
  echo stories "$?"
  tail -9 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a/stories.log
;;
journal)
  env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r4a_test FAULTS=old_probe,probe,old_replica,replica,old_micro800,micro800,old_micro1,micro1,undone ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a/faults.config.mjs -t 'seed 1 keeps' --reporter=verbose > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a/journal.log 2>&1
  echo journal "$?"
  tail -9 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a/journal.log
;;
esac
date -u
