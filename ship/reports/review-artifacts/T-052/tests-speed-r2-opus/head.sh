#!/bin/bash
# The unchanged head in the worktree itself: the five changed files, then src/staff, src/admission* and the lock files.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052spo2_test
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend || exit 1
flock -w 1500 /tmp/yaarian-tests-a.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/build.test.ts src/calls-keyed-lockcall.test.ts src/staff/codes.test.ts src/staff/command.test.ts src/staff/rest.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/h01-five-files.log 2>&1
echo "five files, exit $?"
flock -w 1500 /tmp/yaarian-tests-a.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/staff src/admission > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/h02-staff-admission.log 2>&1
echo "staff and admission, exit $?"
