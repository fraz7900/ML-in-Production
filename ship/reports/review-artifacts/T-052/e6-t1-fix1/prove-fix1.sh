#!/bin/bash
set -eu
cd "$(dirname "$0")/../../projects/yaarian/services/backend"
scratch=${PWD%/projects/yaarian/services/backend}/data/t052-t1
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052t1_test NO_COLOR=1
unset FORCE_COLOR
t1=src/t1-ended-pair.test.ts
accept="accept answers 404 when the call vanishes during the wait"

run() {
  T1_FIX_FAULT="$1" ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 1 \
    --config "$scratch/fix1-faults.mjs" --reporter=default "$2" -t "$3"
}
fail() {
  if run "$1" "$2" "$3" > "$scratch/fix1-$1.log" 2>&1; then
    cat "$scratch/fix1-$1.log"
    return 1
  fi
  rg "LOADED $1:|^[A-Za-z]*Error:|^ +Tests |^ FAIL " "$scratch/fix1-$1.log"
  rg -F "$4" "$scratch/fix1-$1.log" > /dev/null
}

case "$1" in
  base)
    T1_ACCEPT_REPEATS=25 fail base "$t1" "$accept" "25 failed"
    test "$(rg -c '^ FAIL .*accept answers' "$scratch/fix1-base.log")" = 25
    test "$(rg -c '^AssertionError:' "$scratch/fix1-base.log")" = "$(rg -c '^AssertionError: expected \[ 409,' "$scratch/fix1-base.log")"
    ;;
  head)
    T1_ACCEPT_REPEATS=25 run head "$t1" "$accept" > "$scratch/fix1-head.log" 2>&1
    rg "25 passed" "$scratch/fix1-head.log"
    ;;
  faults)
    fail snapshot src/auth/suspended.test.ts 'calls/routes.ts#2' "5 failed"
    fail nonLive "$t1" "reconciliation skips" "call"
    fail liveFirst "$t1" "internal live-only" "not_found"
    fail terminal "$t1" "final terminal" "expected [ 409,"
    fail consent404 "$t1" "flags missing" "3 failed"
    fail catchGone "$t1" "reconciliation skips" "not_found"
    fail catchAll "$t1" "reconciliation skips" "instead of rejecting"
    fail own404 "$t1" "viewer.s suspension" "expected [ 404,"
    # Expected GREEN on this head: the last terminal read now gives the same 404 as this branch.
    run viewerGone "$t1" "$accept" > "$scratch/fix1-viewerGone.log" 2>&1
    rg "LOADED viewerGone:|^ +Tests " "$scratch/fix1-viewerGone.log"
    fail viewerGoneAnd409 "$t1" "$accept" "expected [ 409,"
    ;;
esac
