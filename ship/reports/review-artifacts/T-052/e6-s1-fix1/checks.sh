#!/usr/bin/env bash
set -eo pipefail

cd projects/yaarian/services/backend
YAARIAN_TEST_DATABASE=yaarian_t052s1f_test ../../node_modules/.bin/vitest run \
  --no-fsModuleCache --maxWorkers=2 src/safety/ src/lock-sites*.test.ts \
  src/accept-marker.test.ts src/email-confirmed-at.test.ts src/auth/ \
  src/calls-warmup-consumer.test.ts src/pr1*scan*.test.ts \
  2>&1 | tee ../../../../data/t052-s1f/checks.log
