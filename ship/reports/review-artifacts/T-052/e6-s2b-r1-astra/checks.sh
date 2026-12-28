set -euo pipefail
set -C
unset DATABASE_URL REDIS_URL
export YAARIAN_TEST_DATABASE=yaarian_t052s2ba_test YAARIAN_DB_TESTS=1
cd projects/yaarian/services/backend
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety/ src/auth/ src/staff/ src/lock-sites*.test.ts migration src/email-confirmed-at.test.ts > ../../../../data/t052-s2b-a/checks.log 2>&1
