#!/usr/bin/env bash
set -eo pipefail

cd projects/yaarian/services/backend
export YAARIAN_TEST_DATABASE=yaarian_t052s1f2_test
for run in {1..10}; do
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety/erase/map.test.ts src/safety/erase/f6b-hold.test.ts --reporter=verbose 2>&1 | tee "../../../../data/t052-s1f2/overlap-$run.log" > /dev/null
  echo "Concurrent run $run passed"
done
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety/ src/lock-sites src/accept-marker.test.ts src/email-confirmed-at.test.ts 2>&1 | tee ../../../../data/t052-s1f2/checks.log
