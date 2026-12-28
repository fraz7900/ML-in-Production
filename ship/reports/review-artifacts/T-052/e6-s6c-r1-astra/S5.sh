set -uC
git switch --detach 14b8751b0eccc4da9511f18f56213a4811d295d6 || exit 1
cd projects/yaarian || exit 1
(npm run typecheck > ../../data/t052-s6c-a/S5-types.log 2>&1 && npm run lint > ../../data/t052-s6c-a/S5-lint.log 2>&1) &
checks=$!
cd services/backend || exit 1
flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/lock-sites*.test.ts src/rooms/mint-precheck.test.ts src/safety/erase/call-step.test.ts src/safety/erase/report-call-facts.test.ts > ../../../../data/t052-s6c-a/S5.log 2>&1
tests=$?
wait "$checks"
echo checks $? tests "$tests"
