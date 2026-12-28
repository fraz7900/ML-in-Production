set -eu
cd projects/yaarian/services/backend
unset DATABASE_URL REDIS_URL
export YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s1a_test
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety/ src/lock-sites*.test.ts src/erase-migration.test.ts
