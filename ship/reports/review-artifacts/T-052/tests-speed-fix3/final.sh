#!/bin/bash
# Fix pass 3: both files three times, src/staff once, typecheck, lint. One run at a time, behind lock slot a.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052sp_test
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra
cd "$W/projects/yaarian/services/backend" || exit 1
run() {
  flock -w 1500 /tmp/yaarian-tests-a.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 \
    --exclude 'data/**' "$@"
}
git -C "$W" rev-parse HEAD
run src/staff/rest.test.ts src/staff/codes.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/two-1.log 2>&1; echo "1 $?"
run src/staff/rest.test.ts src/staff/codes.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/two-2.log 2>&1; echo "2 $?"
run src/staff/rest.test.ts src/staff/codes.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/two-3.log 2>&1; echo "3 $?"
run src/staff > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/staff-1.log 2>&1; echo "staff $?"
cd "$W/projects/yaarian" || exit 1
npm run typecheck > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/typecheck-fix3.log 2>&1; echo "typecheck $?"
npm run lint > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/lint-fix3.log 2>&1; echo "lint $?"
cd "$W/data/t052-sp" || exit 1
grep -H -E "Test Files|^ +Tests +[0-9]" two-*.log staff-1.log
