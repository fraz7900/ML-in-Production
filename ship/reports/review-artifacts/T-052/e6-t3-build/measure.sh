#!/bin/bash
set -eu
cd "$(dirname "$0")/../../projects/yaarian/services/backend"
scratch=${PWD%/projects/yaarian/services/backend}/data/t052-t3
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052t3_test FORCE_COLOR=0
for T3_BACKLOG in base slow; do
  export T3_BACKLOG
  ../../node_modules/.bin/vitest run --config "$scratch/measure.mjs" --no-fsModuleCache --maxWorkers 1 \
    src/rooms/erased-call.test.ts -t 'despite 50' > "$scratch/backlog-$T3_BACKLOG.log" 2>&1
  rg 'BACKLOG|Test Files' "$scratch/backlog-$T3_BACKLOG.log"
done
