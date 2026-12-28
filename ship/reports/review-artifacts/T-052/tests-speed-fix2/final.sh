#!/bin/bash
# The changed file twenty times at 88f53c44, one run at a time, behind the shared lock.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052sp_test
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra
cd "$W/projects/yaarian/services/backend" || exit 1
run() {
  flock -w 1500 /tmp/yaarian-tests-a.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 \
    --exclude 'data/**' src/calls-keyed-lockcall.test.ts
}
git -C "$W" rev-parse HEAD
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h01.log 2>&1; echo "1 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h02.log 2>&1; echo "2 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h03.log 2>&1; echo "3 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h04.log 2>&1; echo "4 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h05.log 2>&1; echo "5 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h06.log 2>&1; echo "6 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h07.log 2>&1; echo "7 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h08.log 2>&1; echo "8 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h09.log 2>&1; echo "9 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h10.log 2>&1; echo "10 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h11.log 2>&1; echo "11 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h12.log 2>&1; echo "12 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h13.log 2>&1; echo "13 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h14.log 2>&1; echo "14 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h15.log 2>&1; echo "15 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h16.log 2>&1; echo "16 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h17.log 2>&1; echo "17 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h18.log 2>&1; echo "18 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h19.log 2>&1; echo "19 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/h20.log 2>&1; echo "20 $?"
cd "$W/data/t052-sp3" || exit 1
grep -h -E "^ +Tests +[0-9]" h*.log | sort | uniq -c
