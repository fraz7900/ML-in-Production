#!/usr/bin/env bash
# Does any older test notice that `stored` is set before the COMMIT? One worker each, side by side.
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/t041-s5h-opus-r1
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian || exit 1
run() {
  S5H_FAULT=storedBeforeCommit timeout 110 node_modules/.bin/vitest run --config "$S/vitest.config.mjs" --fsModuleCache=false "$@" 2>&1 \
    | grep -E "Tests |FAIL|Duration|Error:" | sort -u | cut -c1-200 | sed "s|^|[$1] |"
}
run src/backend.test.ts -t "block|cleanup|provision" &
run src/calls-end-races.test.ts &
run src/calls-end.test.ts src/calls-end-twin.test.ts src/calls-held-row.test.ts src/line-block.test.ts &
run src/pair-lock.test.ts src/pair-lock-orderings.test.ts src/pair-lock-deadlock.test.ts src/lost-connection.test.ts &
(node_modules/.bin/eslint services/backend/src/safety services/backend/src/app.ts services/backend/src/logging.ts services/backend/src/services.ts services/backend/src/t041-s5h-block-answer.test.ts; echo "[eslint] exit $?") &
wait
