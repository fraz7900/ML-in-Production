#!/usr/bin/env bash
# usage: run.sh LOGNAME (from the worktree top)
top=$PWD
cd projects/yaarian/services/backend || exit 1
DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1 \
YAARIAN_TEST_DATABASE=yaarian_t053oc_test flock -w 7000 /tmp/yaarian-tests-a.lock \
  npx --no-install vitest run src/staff/truth.test.ts src/bio-opener.test.ts src/safety/erase/f7-story.test.ts \
  --no-fsModuleCache --maxWorkers 2 > "$top/data/t053-oc/$1.log" 2>&1
echo "exit $?"
grep -E "✗|×|Test Files|Tests |FAIL" "$top/data/t053-oc/$1.log" | head -60
