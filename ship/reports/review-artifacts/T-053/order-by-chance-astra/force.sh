#!/bin/bash
set -eu
cd projects/yaarian/services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t053oca_test
export NO_COLOR=1
run_forced_cases() {
  REVIEW_REV="$1" REVIEW_STEP="$2" flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --config ../../../../data/t053-oc-a/force.config.mjs --no-fsModuleCache --maxWorkers 2 --dir src src/staff/truth.test.ts src/bio-opener.test.ts src/safety/erase/f7-story.test.ts -t 'writes a no only|keeps with a report from the profile|F7 case 1: L blocks' --reporter verbose || echo "vitest exit $?"
}
run_forced_cases 5684ee421df4dd9a392de56174b325bd024cfaf5 0 > ../../../../data/t053-oc-a/base-tie.log 2>&1
run_forced_cases 71d9801f328878090fec1924f03c862745c3e4aa 0 > ../../../../data/t053-oc-a/head-tie.log 2>&1
run_forced_cases 5684ee421df4dd9a392de56174b325bd024cfaf5 2000 > ../../../../data/t053-oc-a/base-back.log 2>&1
run_forced_cases 71d9801f328878090fec1924f03c862745c3e4aa 2000 > ../../../../data/t053-oc-a/head-back.log 2>&1
tail -n 8 ../../../../data/t053-oc-a/base-tie.log ../../../../data/t053-oc-a/head-tie.log ../../../../data/t053-oc-a/base-back.log ../../../../data/t053-oc-a/head-back.log
