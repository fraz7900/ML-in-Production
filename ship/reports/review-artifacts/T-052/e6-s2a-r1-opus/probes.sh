#!/usr/bin/env bash
# Run from projects/yaarian/services/backend, one after another (one database).
export YAARIAN_TEST_DATABASE=yaarian_t052s2ar1o_test
OUT=../../../../data/t052-s2ar1-o
run() { npm exec --offline -- vitest run --config "$OUT/vitest.config.mjs" --no-fsModuleCache "${@:2}" > "$OUT/$1.log" 2>&1; echo "$1 exit $?"; grep -E "APPLIED|Tests  |×|AssertionError|migrate\(|locks |in flight|DateStyle SQL:" "$OUT/$1.log" | cut -c1-330; }
PROBE=facts BASE=3d222b2a0163f5b3285c9e398f83dc91840ee349 BASE_FILES=safety/routes.ts,staff/report.ts run facts-base -t "R1"
PROBE=facts FAULT=repair run facts-repair
PROBE=migration run migration-head
PROBE=migration FAULT=repair run migration-repair -t "M1"
