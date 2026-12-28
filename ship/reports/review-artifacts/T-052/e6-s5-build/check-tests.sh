#!/usr/bin/env bash
export YAARIAN_TEST_DATABASE=yaarian_t052s5_test
S5_FAULT=barred-is-permanent ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s5/faults.config.mts src/safety/erase/call-step.test.ts -t 'suspended pair' > ../../../../data/t052-s5/fault-barred.log 2>&1
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --exclude '**/src/data/**' src/safety/ src/calls src/rooms src/staff/ src/report src/lock-sites src/t1- src/t2- > ../../../../data/t052-s5/scoped-tests.log 2>&1
