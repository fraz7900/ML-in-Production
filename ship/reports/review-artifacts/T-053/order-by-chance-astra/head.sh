#!/bin/bash
set -eu
cd projects/yaarian/services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t053oca_test
export NO_COLOR=1
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/staff/truth.test.ts src/bio-opener.test.ts src/safety/erase/f7-story.test.ts > ../../../../data/t053-oc-a/head.log 2>&1
cat ../../../../data/t053-oc-a/head.log
