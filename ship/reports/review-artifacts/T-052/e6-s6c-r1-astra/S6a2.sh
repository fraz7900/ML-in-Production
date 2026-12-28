set -uC
git switch --detach 769f9c269472d1438670c522f579db0bd4b7b116 || exit 1
cd projects/yaarian || exit 1
(npm run typecheck > ../../data/t052-s6c-a/S6a2-types.log 2>&1 && npm run lint > ../../data/t052-s6c-a/S6a2-lint.log 2>&1) &
checks=$!
cd services/backend || exit 1
flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/safety src/staff/asked-erased.test.ts src/lock-sites*.test.ts src/rooms/mint-*.test.ts src/t2-old-calls.test.ts src/talk-schema.test.ts migration > ../../../../data/t052-s6c-a/S6a2.log 2>&1
tests=$?
wait "$checks"
echo checks $? tests "$tests"
