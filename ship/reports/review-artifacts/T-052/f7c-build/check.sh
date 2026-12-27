#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/../../projects/yaarian"
unset DATABASE_URL REDIS_URL
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_f7_test
run_tests() {
  timeout 60s node_modules/.bin/vitest run --root services/backend \
    --no-fsModuleCache --maxWorkers 1 --no-file-parallelism "$@"
}
case "${1:-}" in
  test) shift; run_tests "$@" ;;
  green)
    run_tests src/safety/erase/f7-story.test.ts src/safety/erase/f7-pairs.test.ts
    run_tests src/safety/erase/f7-clock.test.ts
    ;;
  repeat)
    bash ../../data/f7c/check.sh green | tee ../../data/f7c/green-1.log
    bash ../../data/f7c/check.sh green | tee ../../data/f7c/green-2.log
    bash ../../data/f7c/check.sh green | tee ../../data/f7c/green-3.log
    ;;
  typecheck) timeout 60s npm run typecheck ;;
  lint) timeout 60s npm run lint ;;
  lock-sites) run_tests src/lock-sites.test.ts ;;
  cleanup) timeout 10s node --import tsx ../../data/f7c/drop-database.mjs ;;
esac
