#!/bin/bash
# T-052 fix pass 1 at 170d4a30: the five changed files twenty times, the folders once, typecheck, lint. One run at a time.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052sp_test
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra
cd "$W/projects/yaarian/services/backend" || exit 1
run() {
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' \
    src/staff/command.test.ts src/calls-keyed-lockcall.test.ts src/staff/codes.test.ts src/staff/rest.test.ts src/build.test.ts
}
git -C "$W" rev-parse HEAD
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h01.log 2>&1; echo "1 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h02.log 2>&1; echo "2 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h03.log 2>&1; echo "3 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h04.log 2>&1; echo "4 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h05.log 2>&1; echo "5 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h06.log 2>&1; echo "6 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h07.log 2>&1; echo "7 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h08.log 2>&1; echo "8 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h09.log 2>&1; echo "9 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h10.log 2>&1; echo "10 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h11.log 2>&1; echo "11 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h12.log 2>&1; echo "12 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h13.log 2>&1; echo "13 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h14.log 2>&1; echo "14 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h15.log 2>&1; echo "15 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h16.log 2>&1; echo "16 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h17.log 2>&1; echo "17 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h18.log 2>&1; echo "18 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h19.log 2>&1; echo "19 $?"
run > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/h20.log 2>&1; echo "20 $?"
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' src/staff src/admission src/calls-keyed-lockcall src/build.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/folders-1.log 2>&1; echo "folders $?"
cd "$W/projects/yaarian" || exit 1
npm run typecheck > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/typecheck-2.log 2>&1; echo "typecheck $?"
npm run lint > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/lint-2.log 2>&1; echo "lint $?"
