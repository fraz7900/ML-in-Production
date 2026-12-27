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
  cleanup) timeout 10s node --import tsx ../../data/f7d/drop-database.mjs ;;
  test) shift; run_tests "$@" ;;
  repeat)
    run_tests src/safety/erase/f7-story.test.ts src/safety/erase/f7-clock.test.ts > ../../data/f7d/green-1.log 2>&1
    run_tests src/safety/erase/f7-story.test.ts src/safety/erase/f7-clock.test.ts > ../../data/f7d/green-2.log 2>&1
    run_tests src/safety/erase/f7-story.test.ts src/safety/erase/f7-clock.test.ts > ../../data/f7d/green-3.log 2>&1
    ;;
  erase)
    run_tests src/safety/erase/ended.test.ts src/safety/erase/f6b-hold.test.ts > ../../data/f7d/guards-green.log 2>&1
    run_tests src/safety/erase/app-wiring.test.ts src/safety/erase/chat-step.test.ts src/safety/erase/closings.test.ts > ../../data/f7d/erase-1.log 2>&1
    run_tests src/safety/erase/f6c-ab.test.ts src/safety/erase/f6c-d.test.ts src/safety/erase/f6c.test.ts > ../../data/f7d/erase-2.log 2>&1
    run_tests src/safety/erase/f6d-guards.test.ts src/safety/erase/f6d.test.ts src/safety/erase/f6e.test.ts src/safety/erase/f6f.test.ts > ../../data/f7d/erase-3.log 2>&1
    run_tests src/safety/erase/line.test.ts src/safety/erase/loop.test.ts src/safety/erase/reports-by-line.test.ts > ../../data/f7d/erase-4.log 2>&1
    run_tests src/safety/erase/f6b.test.ts > ../../data/f7d/erase-5.log 2>&1
    ;;
esac
