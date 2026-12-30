#!/bin/bash
# Shows the planted fault and which tests turn red. Usage, under the lock: fault.sh <test name pattern> <test files...>
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend || exit 9
pattern=$1; shift
echo "PLANTED:"; git diff -U0 -- src | grep -E "^[-+][^-+]"
export NO_COLOR=1 DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t051h9a_o2_test
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian # pragma: allowlist secret
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose "$@" -t "$pattern" 2>&1 \
  | grep -E "^ +(✓|×|→)|^ +Tests |^[-+] |test\.ts:[0-9]+:[0-9]+" | cut -c1-220
