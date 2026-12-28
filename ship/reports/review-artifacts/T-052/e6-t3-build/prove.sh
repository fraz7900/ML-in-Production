#!/bin/bash
set -eu
cd "$(dirname "$0")/../../projects/yaarian/services/backend"
scratch=${PWD%/projects/yaarian/services/backend}/data/t052-t3
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052t3_test FORCE_COLOR=0

test_case() {
  T3_FAULT="$1" ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 1 \
    --config "$scratch/faults.mjs" src/rooms/erased-call.test.ts -t "$2"
}
fail() {
  if test_case "$1" "$2" > "$scratch/fault-$1.log" 2>&1; then
    cat "$scratch/fault-$1.log"
    return 1
  fi
  rg "LOADED $1:|^AssertionError" "$scratch/fault-$1.log"
  rg -F "$3" "$scratch/fault-$1.log" > /dev/null
}

fail webhook "removes a signed join" "to deeply equal []"
fail sweep "in own_calls" "AssertionError: expected []"
fail split "newly committed live call" "to deeply equal []"
fail early "when LiveKit keeps room" "to match object"
fail unknown "in exclusive" "to deeply equal []"
fail priority "despite 50" "expected true to be false"
fail fairness "same pass as ten failing" "to match object"
test_case measure "despite 50" > "$scratch/backlog-final.log" 2>&1
rg 'BACKLOG|Test Files' "$scratch/backlog-final.log"
test_case none "rooms whose calls were erased" > "$scratch/t3-final.log" 2>&1
rg 'Test Files|Tests ' "$scratch/t3-final.log"
