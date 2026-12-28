#!/usr/bin/env bash
# Run from projects/yaarian/services/backend. One fault at a time against the tracked tests that touch the copy.
export YAARIAN_TEST_DATABASE=yaarian_t052s2ar1o_test
OUT=../../../../data/t052-s2ar1-o
FILES="src/safety/erase/report-call-facts.test.ts src/staff/report.test.ts src/staff/rest.test.ts src/staff/truth.test.ts src/staff/read-shape.test.ts src/report-evidence.test.ts src/report-evidence-migration.test.ts src/staff/store-migration.test.ts src/safety/erase/reports-by-line.test.ts src/call-refs-reports.test.ts"
for fault in "$@"; do
  FAULT=$fault npm exec --offline -- vitest run --config "$OUT/vitest.config.mjs" --no-fsModuleCache $FILES > "$OUT/fault-$fault.log" 2>&1
  echo "== $fault exit $?"
  grep -E "APPLIED|does not fit|Tests  |×|AssertionError|^error:" "$OUT/fault-$fault.log" | sort | uniq -c | cut -c1-230
done
