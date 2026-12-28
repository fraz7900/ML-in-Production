set -uC
cd projects/yaarian/services/backend || exit 1
env FAULT=warm flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/last-step.test.ts -t 'waits for a warm-up' > ../../../../data/t052-s6c-a/joins-warm.log 2>&1
echo warm $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/joins-warm.log; then exit 2; fi
env FAULT=declined flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/last-step.test.ts -t 'waits while the call' > ../../../../data/t052-s6c-a/joins-declined.log 2>&1
echo declined $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/joins-declined.log; then exit 2; fi
env FAULT=pair flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/last-step-finish.test.ts -t 'does not finish while friendships' > ../../../../data/t052-s6c-a/joins-pair.log 2>&1
echo pair $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/joins-pair.log; then exit 2; fi
env PROBE=history flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs --silent=false --reporter=verbose > ../../../../data/t052-s6c-a/joins-history.log 2>&1
echo history $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/joins-history.log; then exit 2; fi
