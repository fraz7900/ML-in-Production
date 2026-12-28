#!/usr/bin/env bash
# From projects/yaarian/services/backend. One worker, own database.
export YAARIAN_TEST_DATABASE=yaarian_t052s5o_test
../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache src/safety src/calls src/rooms src/staff src/report src/lock-sites src/t1- src/t2- > ../../../../data/t052-s5-o/checks.log 2>&1
echo "exit $?"
grep -E "Test Files|Tests  |×|FAIL" ../../../../data/t052-s5-o/checks.log | cut -c1-240
