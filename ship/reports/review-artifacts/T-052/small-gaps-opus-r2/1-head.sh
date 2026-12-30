#!/usr/bin/env bash
# The plain run at the head (tree clean), then the typecheck and eslint of the two files.
set -u
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 1
git rev-parse HEAD
git status --short
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian # pragma: allowlist secret
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052sgo2_test
flock -w 7000 /tmp/yaarian-tests-a.lock /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/s7- --reporter=verbose
echo "vitest exit $?"
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/node_modules/.bin/tsc --noEmit -p tsconfig.json
echo "tsc exit $?"
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian || exit 1
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/node_modules/.bin/eslint services/backend/src/safety/erase/s7-cases.test.ts services/backend/src/safety/erase/test-s7-world.ts
echo "eslint exit $?"
