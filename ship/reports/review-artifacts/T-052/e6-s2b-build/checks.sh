#!/usr/bin/env bash
set -eo pipefail

cd projects/yaarian/services/backend
YAARIAN_TEST_DATABASE=yaarian_t052s2b_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety/ src/auth/ src/staff/ src/lock-sites*.test.ts src/erase-migration.test.ts migration src/email-confirmed-at.test.ts 2>&1 | tee ../../../../data/t052-s2b/checks.log
