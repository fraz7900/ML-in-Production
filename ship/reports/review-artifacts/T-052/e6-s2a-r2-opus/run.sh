#!/usr/bin/env bash
# Run from projects/yaarian/services/backend: run.sh probe <name> | fault <name>... | check <log> <files>...
export YAARIAN_TEST_DATABASE=yaarian_t052s2ar2o_test
OUT=../../../../data/t052-s2ar2-o
mode="$1"
shift
case "$mode" in
  probe)
    PROBE="$1" npm exec --offline -- vitest run --config "$OUT/vitest.config.mjs" --no-fsModuleCache > "$OUT/probe-$1.log" 2>&1
    echo "probe $1 exit $?"
    grep -E "Tests  |×|✗|AssertionError|Error:|^NOTE|^ *(NOTE)" "$OUT/probe-$1.log" | cut -c1-400 ;;
  fault)
    for fault in "$@"; do
      FAULT="$fault" npm exec --offline -- vitest run --config "$OUT/vitest.config.mjs" --no-fsModuleCache src/safety/erase/report-call-facts.test.ts src/staff/report.test.ts src/staff/rest.test.ts src/staff/read-shape.test.ts > "$OUT/fault-$fault.log" 2>&1
      echo "== $fault exit $?"
      grep -E "APPLIED|does not fit|Tests  |×|AssertionError" "$OUT/fault-$fault.log" | sort | uniq -c | cut -c1-230
    done ;;
  check)
    log="$1"
    shift
    npm exec --offline -- vitest run --maxWorkers=2 --no-fsModuleCache "$@" > "$OUT/$log.log" 2>&1
    echo "$log exit $?"
    grep -E "Test Files|Tests  |×|FAIL" "$OUT/$log.log" | cut -c1-220 ;;
esac
