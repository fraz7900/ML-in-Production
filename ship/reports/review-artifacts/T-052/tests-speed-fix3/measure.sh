#!/bin/bash
# The last-page test clean and with each fault, one run at a time. $1 is "old" (counter not yet repaired).
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052sp_test
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/services/backend || exit 1
V="flock -w 1500 /tmp/yaarian-tests-a.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude data/** --config $S/probe.mjs"
ONE=(src/staff/rest.test.ts -t "answers the last page of 800")
run() { $V --mode "$1" "${ONE[@]}"; }
case "$1" in
old)
  run clean > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/old-clean.log 2>&1
  run cte > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/old-cte.log 2>&1
  run count > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/old-count.log 2>&1
  run join > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/old-join.log 2>&1 ;;
new)
  run clean > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/new-clean.log 2>&1
  run cte > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/new-cte.log 2>&1
  run count > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/new-count.log 2>&1
  run join > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp/new-join.log 2>&1 ;;
esac
cd "$S" || exit 1
grep -H -E "^ROWS|FAULT planted|AssertionError|^Error|Tests +[0-9]" "$1"-*.log
