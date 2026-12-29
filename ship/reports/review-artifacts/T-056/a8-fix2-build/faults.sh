#!/bin/bash
# The fault runs, one after another, each behind the slot's lock. $1 is "red" (tests as they were) or "after".
# Run from projects/yaarian/services/backend.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t056a8_test
stage=$1
run() { # name, fault, test file, filter
  local name=$1 fault=$2 log=../../../../data/t056-a8-fix2/$stage-$1.log
  shift 2
  A8_FAULT=$fault flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache \
    --maxWorkers 2 --dir src --reporter verbose --config ../../../../data/t056-a8-fix2/faults.config.mjs \
    "$1" -t "$2" > "$log" 2>&1
  echo "== $stage $name exit $?"
  grep -E '^LOADED|source drift|^CLOSING|^ +[×✓] |^AssertionError|^Error:|^ +Tests ' "$log" | sort | uniq -c
}
pools='takes no picture|opens no connection'
run 590-close v3_close_rejects src/files-off.test.ts "$pools"
run 580-build v3_build_throws src/files-off.test.ts "$pools"
run 580-both v3_start_and_close_reject src/files-off.test.ts "$pools"
run 591-prefix other_prefix src/files/store.test.ts 'answers a saved file'
run 592-slow one_wrong_one_slow src/files-off.test.ts 'takes no picture'
CONSENT_V3_ENABLED=true run 593-env none src/files-off.test.ts "$pools"
