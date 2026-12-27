#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/../../projects/yaarian"
unset DATABASE_URL REDIS_URL
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_f7_test

run_tests() {
  timeout 60s node_modules/.bin/vitest run --root services/backend \
    --no-fsModuleCache --maxWorkers 1 --no-file-parallelism "$@"
}

case "$1" in
  test) shift; run_tests "$@" ;;
  green)
    run_tests src/safety/erase/f7-story.test.ts > ../../data/f7e/story-1.log 2>&1
    run_tests src/safety/erase/f7-story.test.ts > ../../data/f7e/story-2.log 2>&1
    run_tests src/safety/erase/f7-story.test.ts > ../../data/f7e/story-3.log 2>&1
    run_tests src/safety/erase/f7-clock.test.ts src/safety/erase/ended.test.ts src/safety/erase/f6b-hold.test.ts > ../../data/f7e/clock-guards.log 2>&1
    ;;
  cleanup) timeout 10s node --import tsx ../../data/f7e/drop-database.mjs ;;
esac
