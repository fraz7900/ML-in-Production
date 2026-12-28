#!/usr/bin/env bash
set -eo pipefail

cd projects/yaarian/services/backend
YAARIAN_TEST_DATABASE=yaarian_t052s1_test ../../node_modules/.bin/vitest run \
  --no-fsModuleCache --maxWorkers=2 src/safety/ src/erase-migration.test.ts src/lock-sites*.test.ts \
  | tee ../../../../data/t052-s1/safety-and-locks.log
