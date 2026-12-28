set -uC
cd projects/yaarian/services/backend || exit 1
env PROBE=scan flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs --silent=false --reporter=verbose > ../../../../data/t052-s6c-a/detail-scan.log 2>&1
echo scan $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/detail-scan.log; then exit 2; fi
env PROBE=retry flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs --silent=false --reporter=verbose > ../../../../data/t052-s6c-a/detail-retry.log 2>&1
echo retry $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/detail-retry.log; then exit 2; fi
