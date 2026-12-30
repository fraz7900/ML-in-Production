#!/bin/bash
# Runs vitest in services/backend with this review's own database. Usage, under the lock: test.sh <vitest arguments>
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/services/backend || exit 9
export NO_COLOR=1 DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t051h9a_o3_test
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian # pragma: allowlist secret
echo "planted:"
git diff -U0 -- src | grep -E "^[-+][^-+]"
../../node_modules/.bin/vitest run --maxWorkers 2 --reporter=verbose "$@"
echo "vitest exit=$?"
