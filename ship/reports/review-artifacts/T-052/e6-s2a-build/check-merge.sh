#!/usr/bin/env bash
set -eo pipefail

cd projects/yaarian/services/backend
tests=(src/safety/erase/{report-call-facts,map}.test.ts src/staff/{read-shape,report,rest,store-migration,truth}.test.ts src/report-evidence-migration.test.ts)
YAARIAN_TEST_DATABASE=yaarian_t052s2a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 "${tests[@]}" 2>&1 | tee ../../../../data/t052-s2a/merge-checks.log
