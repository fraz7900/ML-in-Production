set -uC
cd projects/yaarian/services/backend || exit 1
env FAULT=linked flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/staff/codes.test.ts -t 'joins the old line' > ../../../../data/t052-s6c-a/extra-linked.log 2>&1
echo linked $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/extra-linked.log; then exit 2; fi
env FAULT=retryCount flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/call-step.test.ts > ../../../../data/t052-s6c-a/extra-retryCount.log 2>&1
echo retryCount $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/extra-retryCount.log; then exit 2; fi
env flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/settings-list.test.ts src/talk/readme.test.ts src/auth/account-status.test.ts src/safety/erase/call-step.test.ts src/safety/erase/consent-step.test.ts > ../../../../data/t052-s6c-a/extra-undefined.log 2>&1
echo undefined $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/extra-undefined.log; then exit 2; fi
