#!/bin/bash
set -eu
cd projects/yaarian/services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t053oca_test
export NO_COLOR=1 REVIEW_REV=71d9801f328878090fec1924f03c862745c3e4aa REVIEW_STEP=1000
run_boundary() {
  REVIEW_ASCENDING="$1" flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --config ../../../../data/t053-oc-a/force.config.mjs --no-fsModuleCache --maxWorkers 2 --dir src src/bio-opener.test.ts -t 'keeps with a report from the profile' --reporter verbose || echo "vitest exit $?"
}
run_boundary 0 > ../../../../data/t053-oc-a/boundary-desc.log 2>&1
run_boundary 1 > ../../../../data/t053-oc-a/boundary-asc.log 2>&1
tail -n 8 ../../../../data/t053-oc-a/boundary-desc.log ../../../../data/t053-oc-a/boundary-asc.log
