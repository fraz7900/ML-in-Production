set -eu
cd projects/yaarian/services/backend
unset DATABASE_URL REDIS_URL
export YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s4a_test
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety/ src/consent src/calls/ src/staff/ src/lock-sites src/t1- > ../../../../data/t052-s4-a/checks.log 2>&1
