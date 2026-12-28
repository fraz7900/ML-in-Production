set -eu
export YAARIAN_TEST_DATABASE=yaarian_t052s2ar2a_test
export YAARIAN_DB_TESTS=1
../../node_modules/.bin/vitest run --maxWorkers=2 --no-fsModuleCache src/safety/ src/staff/ src/report migration src/lock-sites src/call-refs-reports.test.ts > ../../../../data/t052-s2ar2-a/checks.log 2>&1
