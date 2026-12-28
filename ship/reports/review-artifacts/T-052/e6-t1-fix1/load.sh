#!/bin/bash
# A second load beside the proof runs: the whole T1 file, five times over, in a database of its own.
cd "$(dirname "$0")/../../projects/yaarian/services/backend" || exit 1
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052t1load_test NO_COLOR=1
unset FORCE_COLOR
for turn in 1 2 3 4 5; do
  echo "turn $turn starts $(date +%T)"
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 1 src/t1-ended-pair.test.ts
  echo "turn $turn exit $? $(date +%T)"
done
