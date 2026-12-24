#!/usr/bin/env bash
# Each line: fault, then the backend's test files that should notice it. Prints the failing tests of each run.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/projects/yaarian/services/backend || exit 1
config=../../../../data/t041-s5g-opus-r1/vitest.config.ts
run() {
  local fault=$1; shift
  echo "=== ${fault:-no fault}: $*"
  FAULT=$fault timeout 280 ../../node_modules/.bin/vitest run --config "$config" --maxWorkers=1 --fsModuleCache=false "$@" 2>&1 \
    | grep -E "^ +(×|✗)|^ +Tests|^ +Test Files|not found|AssertionError|Unhandled" | sort -u | cut -c1-230
}
case $1 in
  plain) run "" src/calls-held-row.test.ts src/calls-end-twin.test.ts src/calls-closing.test.ts src/calls-must-end.test.ts src/test-call-ends.test.ts src/lock-sites.one-live-call.test.ts ;;
  media)
    for fault in 1661-gone 1661-any-error ask-before-signing pause-always ask-waits-not-for-ring; do run $fault src/calls-held-row.test.ts; done ;;
  rows)
    run block-waits src/calls-end-twin.test.ts
    run block-waits src/calls-held-row.test.ts
    run closing-waits src/calls-closing.test.ts
    run no-loop src/calls-end-twin.test.ts ;;
  rest)
    run one-page src/calls-must-end.test.ts
    run closed-is-staff src/calls-must-end.test.ts src/calls-closing.test.ts
    run retry-measures-both src/test-call-ends.test.ts
    run scanner-1722 src/lock-sites.one-live-call.test.ts
    run scanner-1521 src/lock-sites.one-live-call.test.ts ;;
esac
