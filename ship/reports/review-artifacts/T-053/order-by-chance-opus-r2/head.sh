#!/usr/bin/env bash
# The three files as a whole, unforced, at the head.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 9
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t053oco2_test
{
  git rev-parse HEAD
  git status --short
  flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src \
    src/bio-opener.test.ts src/staff/truth.test.ts src/safety/erase/f7-story.test.ts
  echo "exit $?"
} > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t053-oc-o2/head.log 2>&1
