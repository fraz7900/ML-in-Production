#!/usr/bin/env bash
# One filtered run with one planted fault switched on: fault.sh FAULT FILE NAME-PATTERN
set -u
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 1
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian # pragma: allowlist secret
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052sgo2_test
export FAULT="$1"
flock -w 7000 /tmp/yaarian-tests-a.lock /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src "$2" -t "$3" --reporter=verbose
echo "fault $1: vitest exit $?"
