#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/../../projects/yaarian"
unset DATABASE_URL REDIS_URL
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_f7_test
run_tests() {
  timeout 60s node_modules/.bin/vitest run --root services/backend \
    --no-fsModuleCache --maxWorkers 1 --no-file-parallelism src/safety/erase/f7- "$@"
}
case "${1:-}" in
  test) shift; run_tests "$@" ;;
  repeat)
    run_tests | tee ../../data/f7b/green-1.log
    run_tests | tee ../../data/f7b/green-2.log
    run_tests | tee ../../data/f7b/green-3.log
    ;;
  stress)
    timeout 60s npm run typecheck -w @yaarian/backend > ../../data/f7b/stress-typecheck.log 2>&1 &
    f7_type_pid=$!
    timeout 60s npm run lint > ../../data/f7b/stress-lint.log 2>&1 &
    f7_lint_pid=$!
    f7_status=0
    run_tests -t 'F7 case [45]:' || f7_status=1
    wait "$f7_type_pid" || f7_status=1
    wait "$f7_lint_pid" || f7_status=1
    exit "$f7_status"
    ;;
  typecheck) timeout 60s npm run typecheck ;;
  lint) timeout 60s npm run lint ;;
  cleanup) timeout 10s node --import tsx ../../data/f7b/drop-database.mjs ;;
esac
