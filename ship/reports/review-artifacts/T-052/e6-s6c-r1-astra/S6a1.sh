set -uC
git switch --detach ff8bb957b2336c668f367923ad9292d87a571fb1 || exit 1
cd projects/yaarian || exit 1
(npm run typecheck > ../../data/t052-s6c-a/S6a1-types.log 2>&1 && npm run lint > ../../data/t052-s6c-a/S6a1-lint.log 2>&1) &
checks=$!
cd services/backend || exit 1
flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/safety/erase/consent-step.test.ts src/safety/erase/last-step.test.ts > ../../../../data/t052-s6c-a/S6a1.log 2>&1
tests=$?
wait "$checks"
echo checks $? tests "$tests"
