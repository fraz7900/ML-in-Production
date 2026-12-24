#!/usr/bin/env bash
# Related server files, each in its own process with one worker, side by side; then the two faults that the new file misses.
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/t041-s5h-opus-r1
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian || exit 1
run() { # label, fault or -, own or -, files
  local label=$1 fault=$2 own=$3; shift 3
  [ "$fault" = - ] && fault=
  [ "$own" = - ] && own=
  S5H_FAULT=$fault S5H_OWN=$own timeout 170 node_modules/.bin/vitest run --config "$S/vitest.config.mjs" --fsModuleCache=false "$@" 2>&1 \
    | grep -E "Tests |FAIL|Duration|does not match|Error:" | sort -u | cut -c1-230 | sed "s/^/[$label] /"
}
run own+storedBeforeCommit storedBeforeCommit 1 &
run twin+endedReason endedReason - src/calls-end-twin.test.ts src/calls-end.test.ts &
run races - - src/calls-end-races.test.ts &
run small - - src/calls-end-twin.test.ts src/calls-end.test.ts src/calls-end-neutral.test.ts src/calls-held-row.test.ts src/calls-must-end.test.ts src/lost-connection.test.ts src/line-block.test.ts src/lock-sites.test.ts &
wait
