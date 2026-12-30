#!/bin/bash
set -euo pipefail
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend
test "$(git rev-parse HEAD)" = 6c73e6f2347151aa5df7fee68c7fa6433d7c21e9
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t053rta_test
export TZ=America/New_York
red=0
ASTRA_BASE=yes flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config ../../../../data/t053-rt-a/probe.mjs src/staff/read.test.ts src/staff/k3n-repro.test.ts -t 'gives reports written|Astra 782 delta' > ../../../../data/t053-rt-a/red.log 2>&1 || red=$?
tail -15 ../../../../data/t053-rt-a/red.log
ASTRA_BASE=no flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config ../../../../data/t053-rt-a/probe.mjs src/staff/read.test.ts src/staff/k3n-repro.test.ts -t 'the lists staff see|Astra 782' > ../../../../data/t053-rt-a/green.log 2>&1
tail -15 ../../../../data/t053-rt-a/green.log
test "$red" = 1
