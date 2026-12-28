set -eu
export YAARIAN_TEST_DATABASE=yaarian_t052s1r2a_test YAARIAN_DB_TESTS=1 NODE_ENV=test
unset DATABASE_URL REDIS_URL
cd projects/yaarian
status=0
npm run typecheck > ../../data/t052-s1r2-a/typecheck.log 2>&1 || status=1
npm run lint > ../../data/t052-s1r2-a/lint.log 2>&1 || status=1
cd services/backend
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety/ src/lock-sites*.test.ts src/accept-marker.test.ts src/email-confirmed-at.test.ts src/erase-migration.test.ts > ../../../../data/t052-s1r2-a/scoped.log 2>&1 || status=1
exit "$status"
