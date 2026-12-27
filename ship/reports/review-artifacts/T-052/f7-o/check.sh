#!/usr/bin/env bash
# T-052 F7 review (O). Run from the root of the worktree: bash data/f7-o/check.sh <green|probe|fault ID [all]|load|typecheck|lint|clean>
set -uo pipefail
cd -- "$(dirname -- "$0")/../../projects/yaarian"
unset DATABASE_URL REDIS_URL FAULT
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_f7o_test
run() { timeout 280s node node_modules/vitest/vitest.mjs run --config ../../data/f7-o/vitest.config.mjs "$@"; }
case "${1:-}" in
  green) run src/safety/erase/f7- 2>&1 | tee ../../data/f7-o/green.log ;;
  make) node ../../data/f7-o/make-probe.mjs ;;
  probe) run story.probe.ts -t "$2" 2>&1 | tee "../../data/f7-o/probe-$3.log" ;;
  first)
    # Independent parts, each with fixtures in a schema of its own.
    bash ../../data/f7-o/check.sh probe "P1" p1 > /dev/null &
    bash ../../data/f7-o/check.sh probe "P2" p2 > /dev/null &
    bash ../../data/f7-o/check.sh probe "P3.*open" p3a > /dev/null &
    bash ../../data/f7-o/check.sh probe "P3.*ended" p3b > /dev/null &
    bash ../../data/f7-o/check.sh probe "P[45]" p45 > /dev/null &
    bash ../../data/f7-o/check.sh typecheck > /dev/null &
    bash ../../data/f7-o/check.sh lint > /dev/null &
    wait ;;
  faults)
    # The story file four times at once; the clock file alone, its races use one lock of the whole database.
    for id in o1 o2 o3 o4 x5; do node ../../data/f7-o/run-faults.mjs --story "$id" > /dev/null & done
    node ../../data/f7-o/run-faults.mjs --clock o1 o2 o3 o4 > /dev/null &
    wait ;;
  fault) node ../../data/f7-o/run-faults.mjs "${@:2}" ;;
  older) node ../../data/f7-o/jobs.mjs older ;;
  load) node ../../data/f7-o/jobs.mjs load ;;
  slow) node ../../data/f7-o/jobs.mjs slow ;;
  typecheck) timeout 200s npm run typecheck 2>&1 | tee ../../data/f7-o/typecheck.log ;;
  lint) timeout 200s npm run lint 2>&1 | tee ../../data/f7-o/lint.log ;;
  clean) timeout 20s node --import tsx ../../data/f7-o/drop-database.mjs ;;
esac
