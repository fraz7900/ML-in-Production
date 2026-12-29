#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend || exit 1
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/watch.log
grep -E 'FAIL |Error:|Tests |✓ |× ' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/opener.log /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/stories.log | cut -c 1-290
sed -n '851,941p' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/source.txt
grep -nE 'hours?|minutes?|line' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/src/friend-request-end.test.ts | head -32
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r3a_test FAULTS=failDO:cases:old,queue:cases:old /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/faults.config.mjs --disableConsoleIntercept -t 'empties the opener' > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/oldwatch.log 2>&1
echo oldwatch exit=$?
tail -20 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/oldwatch.log
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r3a_test FAULTS=overlap:model,delay:model,report:model,goBack:model,undone:model,rolledBack:model /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/faults.config.mjs --disableConsoleIntercept -t 'seed .* keeps' > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/journal.log 2>&1
echo journal exit=$?
tail -20 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/journal.log
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r3a_test FAULTS=replica:model,replica:model:old,micro:model /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/faults.config.mjs --disableConsoleIntercept -t 'seed .* keeps' > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/independent.log 2>&1
echo independent exit=$?
tail -20 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/independent.log
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/marks.log

