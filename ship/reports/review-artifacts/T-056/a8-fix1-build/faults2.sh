#!/bin/bash
# Repair 1: typecheck, lint and the fault runs, one after another, each behind the slot's lock.
# Run from projects/yaarian/services/backend.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t056a8_test
out=../../../../data/t056-a8
(cd ../.. && flock -w 7000 /tmp/yaarian-tests-b.lock npm run typecheck > ../../data/t056-a8/typecheck-fix1.log 2>&1; echo "typecheck exit $?")
(cd ../.. && flock -w 7000 /tmp/yaarian-tests-b.lock npm run lint > ../../data/t056-a8/lint-fix1.log 2>&1; echo "lint exit $?")
run() { # fault, test files and filter
  local fault=$1 log=$out/g-$1.log
  shift
  A8_FAULT=$fault flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache \
    --maxWorkers 2 --dir src --config ../../../../data/t056-a8/faults2.config.mjs "$@" > "$log" 2>&1
  echo "== $fault exit $?"
  grep -E '^LOADED|source drift|^GUARD|^SESSIONS|^ +× |^AssertionError|^ +Tests ' "$log" | sort | uniq -c
}
run astra_guard src/files/take.test.ts -t 'not written out'
run astra_guard_narrowed src/files/take.test.ts -t 'not written out'
run controls_narrowed src/files/take.test.ts -t 'not written out'
run astra_route_v3_off src/files-off.test.ts -t 'takes no picture'
run route_v3_on src/files-off.test.ts -t 'takes no picture'
run route_heic src/files-off.test.ts -t 'takes no picture'
run route_multipart src/files-off.test.ts -t 'takes no picture'
run full_not_caught src/files/store.test.ts -t 'word about it cannot'
run other_id src/files/store.test.ts -t 'word about it cannot'
run second_is_queried src/files/store.test.ts -t 'judges the second connection'
run astra_failed_start src/files-switch.test.ts -t 'background job first'
run astra_failed_start_unrepaired src/files-switch.test.ts -t 'background job first'
