#!/usr/bin/env bash
# One case with one worker; called by pairs.sh, which holds the lock. Usage: one.sh LABEL STEP|none low|high [files...]
set -u
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 9
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t053oco_test
label="$1"; step="$2"; id="$3"; shift 3
if [ "$step" != none ]; then export FORCE_STEP_MS="$step" FORCE_ID="$id"; fi
if [ $# -eq 0 ]; then set -- src/staff/truth.test.ts src/bio-opener.test.ts src/safety/erase/f7-story.test.ts; fi
out=$(../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 1 --dir src "$@" 2>&1); code=$?
echo "=== $label step=$step id=$id exit=$code"
printf '%s\n' "$out" | grep -E '^ +×|Error:|Test Files|Tests |Duration' | cut -c1-200
