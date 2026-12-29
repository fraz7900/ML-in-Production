#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend || exit 1
date -u
ls -l /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a
tail -40 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/marks.log
lslocks --noheadings --output PID,PATH | grep -F /tmp/yaarian-tests-b.lock
grep -hE 'FAIL |Error:|Tests |Test Files|Duration |Unhandled|no request made' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/journal.log /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/independent.log | cut -c 1-420
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r3a_test S7_SEED=93157 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src s7-model > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/seed93157.log 2>&1
echo seed93157 exit=$?
tail -20 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/seed93157.log
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r3a_test FAULTS=slow S7_SEED=30383 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/more.config.mjs --disableConsoleIntercept  > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/slow.log 2>&1
echo slow exit=$?
tail -20 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/slow.log
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r3a_test FAULTS=bio:worlds,bioTail:worlds /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/faults.config.mjs --disableConsoleIntercept  > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/worlds.log 2>&1
echo worlds exit=$?
tail -20 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/worlds.log
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r3a_test FAULTS=twentyMinutes  /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/more.config.mjs --disableConsoleIntercept  > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/minutes.log 2>&1
echo minutes exit=$?
tail -20 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/minutes.log
grep -hE 'FAIL |Error:|Tests |Test Files|Duration |Unhandled|no request made' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/seed93157.log /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/slow.log /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/worlds.log /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/minutes.log | cut -c 1-420
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/more.log
git status --short
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/marks.log

