#!/bin/bash
# The two 365 runs again, after the fault's text was made to fit one place only.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t056a8_test
for fault in slow_discard slow_discard_old_poll; do
  log=../../../../data/t056-a8/f-365-again-$fault.log
  A8_FAULT=$fault flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache \
    --maxWorkers 2 --dir src --config ../../../../data/t056-a8/faults.config.mjs \
    src/auth/small-clean-files.test.ts -t 'before it is sent' 2>&1 | tee "$log" |
    grep -E '^LOADED|source drift|^ +× |^AssertionError|^ +Tests '
done
