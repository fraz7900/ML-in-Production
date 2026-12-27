#!/bin/bash
# Four runs side by side, own databases a to d.
export NO_COLOR=1 DEPLOY_ENV=test YAARIAN_DB_TESTS=1 TMPDIR=/home/fraz79/projects/paseo-trial-repo/data/orch-f8/tmp
unset DATABASE_URL REDIS_URL FORCE_COLOR
cd /home/fraz79/projects/paseo-trial-repo/data/orch-f8/fresh/projects/yaarian || exit 1
V="node_modules/.bin/vitest run --root services/backend --config /home/fraz79/projects/paseo-trial-repo/data/orch-f8/race408.mjs --no-fsModuleCache --maxWorkers 1 src/upgrade.test.ts -t RACE408"
CASE=asis YAARIAN_TEST_DATABASE=yaarian_orch_a_test taskset -c 3 $V > /home/fraz79/projects/paseo-trial-repo/data/orch-f8/logs-408/asis-1.log 2>&1 &
CASE=asis YAARIAN_TEST_DATABASE=yaarian_orch_b_test taskset -c 3 $V > /home/fraz79/projects/paseo-trial-repo/data/orch-f8/logs-408/asis-2.log 2>&1 &
CASE=stall YAARIAN_TEST_DATABASE=yaarian_orch_c_test $V > /home/fraz79/projects/paseo-trial-repo/data/orch-f8/logs-408/stall.log 2>&1 &
CASE=stallfixed YAARIAN_TEST_DATABASE=yaarian_orch_d_test $V > /home/fraz79/projects/paseo-trial-repo/data/orch-f8/logs-408/stallfixed.log 2>&1 &
wait
cd /home/fraz79/projects/paseo-trial-repo/data/orch-f8/logs-408 || exit 1
for f in asis-1 asis-2 stall stallfixed; do
  echo "== $f"
  grep -aoE 'LOADED [a-z]+' $f.log | sort -u
  grep -aoE 'RACE (LATE|atonce)' $f.log | sort | uniq -c
  grep -a 'RACE LATE' $f.log | head -4
  grep -aE '  Tests |AssertionError|ms$' $f.log | head -5
done
