#!/usr/bin/env bash
# Run from projects/yaarian/services/backend. The scoped checks of the brief, in independent parts, at most 2 workers.
export YAARIAN_TEST_DATABASE=yaarian_t052s2ar1o_test
OUT=../../../../data/t052-s2ar1-o
part() { npm exec --offline -- vitest run --maxWorkers=2 --no-fsModuleCache "${@:2}" > "$OUT/$1.log" 2>&1; echo "$1 exit $?"; grep -E "Test Files|Tests  |×|FAIL" "$OUT/$1.log" | cut -c1-220; }
case "$1" in
  a) part check-safety src/safety/ ;;
  b) part check-staff src/staff/ ;;
  c) part check-rest src/report migration.test.ts src/lock-sites src/call-refs-reports.test.ts src/account-created-at-privacy.test.ts src/calls-end-twin.test.ts ;;
esac
