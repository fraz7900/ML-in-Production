#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 2
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r3a_test
exec 9>/tmp/yaarian-tests-b.lock
flock -w 7000 9 || exit 2
FAULTS=end:cases,alias:cases,batch:cases,chain:cases,profileLate:cases,profileEarly:cases,savedBar:cases,laterClosed:cases,latestEnd:cases,usedClosedDeclined:cases,v2confirm:cases,v3confirm:cases ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/review.config.mjs -t 'opener with the chat|only suspended|profile at hour 672|five days after|40 hours after|only declined|fresh receipt' > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/stories.log 2>&1
echo stories $?
grep -E "✓ |❯ |FAIL |Error:| Tests |Duration|WATCHER|CLEANUP" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/stories.log | cut -c1-200 | tail -70
FAULTS=delay:model,overlap:model,goBack:model,report:model,undone:model,rolledBack:model ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/review.config.mjs -t 'seed 1 keeps' > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/seedfaults.log 2>&1
echo seedfaults $?
grep -E "✓ |❯ |FAIL |Error:| Tests |Duration|WATCHER|CLEANUP" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/seedfaults.log | cut -c1-200 | tail -70
FAULTS=bio:worlds,bioTail:worlds ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/review.config.mjs  > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/bios.log 2>&1
echo bios $?
grep -E "✓ |❯ |FAIL |Error:| Tests |Duration|WATCHER|CLEANUP" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/bios.log | cut -c1-200 | tail -70
