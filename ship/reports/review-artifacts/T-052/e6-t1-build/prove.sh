#!/bin/bash
set -eu
cd "$(dirname "$0")/../../projects/yaarian"
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052t1_test FORCE_COLOR=0
scratch=${PWD%/projects/yaarian}/data/t052-t1

run() {
  T1_FAULT="$1" node_modules/.bin/vitest run --root services/backend --config "$scratch/mutations.mjs" \
    --no-fsModuleCache --maxWorkers 1 --reporter=default "$2" -t "$3"
}

fail() {
  if run "$1" "$2" "$3" > "$scratch/$1.log" 2>&1; then
    cat "$scratch/$1.log"
    return 1
  fi
  rg "LOADED $1:" "$scratch/$1.log"
  rg -F "$4" "$scratch/$1.log"
}

legacy=src/consent-legacy-rise-stamps.test.ts
legacy_title="legacy rise authorizer reads both toggles"
case "$1" in
  main)
    file=src/t1-ended-pair.test.ts
    fail chat "$file" "chat GET waits" "expected 'waited'"
    fail legacy "$file" "v1 PUT waits" "expected 'waited'"
    fail v3 "$file" "v3 GET waits" "expected 'waited'"
    fail create "$file" "call create skips the key" "expected 'waited'"
    fail row "$file" "chat GET answers 404" "expected [ 500,"
    fail inside "$file" "v2 PUT waits" "expected 'waited'"
    ;;
  forced-before)
    fail forced-before "$legacy" "$legacy_title" "to have a length of 1"
    ;;
  forced-after)
    run forced-after "$legacy" "$legacy_title" > "$scratch/forced-after.log" 2>&1
    rg "LOADED forced-after:|FORCED SETTINGS HOLD|Test Files" "$scratch/forced-after.log"
    fail forced-mutant "$legacy" "$legacy_title" "to have a length of 1"
    ;;
  baseline)
    T1_SERIAL_REPLIES=1 T1_REPLY_LOG_DIR="$scratch/base" \
      run baseline src/t1-ended-pair.test.ts "same status and body|preserves accept replies" > "$scratch/base/serial.log" 2>&1
    rg "LOADED BASE:|Test Files" "$scratch/base/serial.log"
    ;;
  final)
    T1_SERIAL_REPLIES=1 T1_REPLY_LOG_DIR="$scratch/after" \
      run final src/t1-ended-pair.test.ts "same status and body|preserves accept replies" > "$scratch/after/serial.log" 2>&1
    rg "Test Files" "$scratch/after/serial.log"
    ;;
  verify)
    cd "${PWD%/projects/yaarian}"
    bash "$scratch/prove.sh" main
    bash "$scratch/prove.sh" forced-after
    bash "$scratch/prove.sh" baseline
    bash "$scratch/prove.sh" final
    ;;
esac
