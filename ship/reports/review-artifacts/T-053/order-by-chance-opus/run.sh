#!/usr/bin/env bash
# Usage: bash run.sh LABEL FORCE_STEP_MS|none [low|high]. The three files as a whole, behind the shared lock.
set -u
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 9
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t053oco_test
if [ "$2" != none ]; then export FORCE_STEP_MS="$2" FORCE_ID="${3:-low}"; fi
echo "=== $1 step=$2 id=${3:-} $(date -Is)"
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src \
  src/staff/truth.test.ts src/bio-opener.test.ts src/safety/erase/f7-story.test.ts 2>&1 \
  | grep -vE '^\s*$|^ +at ' | grep -E '✓|×|FAIL|Error:|Test Files|Tests |Duration|^\s+[-+] ' | cut -c1-220
echo "vitest exit ${PIPESTATUS[0]}"
