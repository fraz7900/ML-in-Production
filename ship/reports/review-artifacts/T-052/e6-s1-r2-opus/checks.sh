#!/usr/bin/env bash
# Run from projects/yaarian/services/backend.
set -eo pipefail
unset DATABASE_URL REDIS_URL
export YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s1r2o_test NO_COLOR=1
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety/ src/lock-sites*.test.ts src/accept-marker.test.ts src/email-confirmed-at.test.ts
