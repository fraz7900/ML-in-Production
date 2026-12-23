#!/bin/bash
# One loaded round of the unfaulted copy: 4 busy processes for at most 50 s, the five files over two one-worker lanes.
base=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t047-s3-opus-r2
cd "$base/head/services/backend" || exit 1
uptime
for _ in 1 2 3 4; do timeout 50 node -e "for(;;);" & done
run() {
  node ../../node_modules/vitest/vitest.mjs run "$@" --reporter=verbose 2>&1 \
    | grep -E "^ +(×|→)|Test Files|Tests  |Duration|Unhandled" | cut -c1-200
}
run src/join-removal.test.ts src/join-check.test.ts &
first=$!
run src/pr139-r2-repro.test.ts src/pr139-r3-repro.test.ts src/consent-migration.test.ts &
second=$!
wait "$first" "$second"
uptime
wait
