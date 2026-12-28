#!/usr/bin/env bash
set -uo pipefail
set -o noclobber
cd projects/yaarian/services/backend || exit 1
export YAARIAN_TEST_DATABASE=yaarian_t052s4f_test
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety/erase/consent-step.test.ts > ../../../../data/t052-s4-f/green-s4-holder-pid.log 2>&1 || exit 1
S4_FAULT=missing ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --config ../../../../data/t052-s4-f/faults.config.mjs src/safety/erase/consent-step.test.ts -t 'clock retreats' > ../../../../data/t052-s4-f/fault-missing.log 2>&1
S4_FAULT=due ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --config ../../../../data/t052-s4-f/faults.config.mjs src/safety/erase/consent-step.test.ts -t 'clock retreats' > ../../../../data/t052-s4-f/fault-due.log 2>&1
S4_FAULT=commit ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --config ../../../../data/t052-s4-f/faults.config.mjs src/safety/erase/consent-step.test.ts -t 'clock retreats' > ../../../../data/t052-s4-f/fault-commit.log 2>&1
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety/erase src/consent src/lock-sites*.test.ts > ../../../../data/t052-s4-f/related-suites.log 2>&1
