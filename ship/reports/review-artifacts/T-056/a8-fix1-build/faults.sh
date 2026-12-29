#!/bin/bash
# T-056 A8 fault runs, one after another, each behind the slot's lock. Run from projects/yaarian/services/backend.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t056a8_test
out=../../../../data/t056-a8
run() { # fault, log file, test files and filter
  local fault=$1 log=$2
  shift 2
  A8_FAULT=$fault flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache \
    --maxWorkers 2 --dir src --config ../../../../data/t056-a8/faults.config.mjs "$@" > "$log" 2>&1
  echo "== $fault exit $?"
  grep -E '^LOADED|source drift|CHECKED OUT|^ +× |^AssertionError|^TestTimeoutError|^ +Tests ' "$log" | sort | uniq -c
}
run word_not_caught "$out/f-430.log" src/files/store.test.ts -t 'cannot be said'
run lines_apart "$out/f-320.log" src/files-switch.test.ts -t 'refuses a limit'
run named_skip "$out/f-331.log" src/files-switch.test.ts -t 'under its real name'
run pools_said_first "$out/f-240.log" src/files-switch.test.ts -t 'background job first'
run route_webp "$out/f-241-webp.log" src/files-off.test.ts -t 'takes no picture'
run route_octets "$out/f-241-octets.log" src/files-off.test.ts -t 'takes no picture'
run route_options "$out/f-262-options.log" src/files-off.test.ts -t 'takes no picture'
run route_behind_setting "$out/f-262-setting.log" src/files-off.test.ts -t 'takes no picture'
run object_catchall "$out/f-263.log" src/files-off.test.ts -t 'no field for a photo'
run waiter_fails "$out/f-330.log" src/safety/erase/files-ground.test.ts -t 'ends in ROLLBACK'
run waiter_fails_unrepaired "$out/f-330-unrepaired.log" src/safety/erase/files-ground.test.ts -t 'ends in ROLLBACK'
run by_error_code "$out/f-360.log" src/auth/small-clean-files.test.ts -t 'answer to the COMMIT'
run slow_discard "$out/f-365-new.log" src/auth/small-clean-files.test.ts -t 'before it is sent'
run slow_discard_old_poll "$out/f-365-old.log" src/auth/small-clean-files.test.ts -t 'before it is sent'
run least_550 "$out/f-450-550.log" src/files/store.test.ts -t 'judges the'
run least_499 "$out/f-450-499.log" src/files/store.test.ts -t 'judges the'
run second_use_1650 "$out/f-450-second-1650.log" src/files/store.test.ts -t 'judges the'
run second_use_never "$out/f-450-second-never.log" src/files/store.test.ts -t 'judges the'
run refused_is_queried "$out/f-461.log" src/files/store.test.ts -t 'judges the connection'
run no_guard "$out/f-451-noguard.log" src/files/store.test.ts -t 'holds the 5 s'
run slow_server_360 "$out/f-451-server.log" src/files/store.test.ts -t 'holds the 5 s'
run any_string "$out/f-462-any.log" src/files/take.test.ts -t 'not written out'
run no_string "$out/f-462-none.log" src/files/take.test.ts -t 'not written out'
