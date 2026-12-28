#!/usr/bin/env bash
export YAARIAN_TEST_DATABASE=yaarian_t052s5_test
S5_FAULT=barred-is-permanent ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s5/faults.config.mts src/safety/erase/call-step.test.ts -t 'suspended pair' > ../../../../data/t052-s5/fault-barred.log 2>&1
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s5/vitest.config.mts plan.probe.test.ts report-cycle.probe.test.ts > ../../../../data/t052-s5/probes.log 2>&1
