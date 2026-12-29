#!/bin/bash
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t056a8_test
for fault in astra_failed_start astra_failed_start_unrepaired; do
  log=../../../../data/t056-a8/g-again-$fault.log
  A8_FAULT=$fault flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache \
    --maxWorkers 2 --dir src --config ../../../../data/t056-a8/faults2.config.mjs \
    src/files-switch.test.ts -t 'background job first' 2>&1 | tee "$log" |
    grep -E '^LOADED|source drift|^SESSIONS|^ +× |^AssertionError|^ +Tests '
done
