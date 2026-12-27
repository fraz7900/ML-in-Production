#!/bin/bash
# Three measured runs beside other database tests of the same database, all on two shared cores.
export NO_COLOR=1 DEPLOY_ENV=test YAARIAN_DB_TESTS=1 TMPDIR=/home/fraz79/projects/paseo-trial-repo/data/orch-f8/tmp
export YAARIAN_TEST_DATABASE=yaarian_orch_a_test
unset DATABASE_URL REDIS_URL FORCE_COLOR
mkdir -p /home/fraz79/projects/paseo-trial-repo/data/orch-f8/logs-tuple
cd /home/fraz79/projects/paseo-trial-repo/data/orch-f8/fresh/projects/yaarian || exit 1
B="node_modules/.bin/vitest run --root services/backend --no-fsModuleCache"
taskset -c 2,3 $B --maxWorkers 3 src/talk src/friend src/safety/block > /home/fraz79/projects/paseo-trial-repo/data/orch-f8/logs-tuple/beside.log 2>&1 &
for i in 1 2 3; do
  taskset -c 2,3 $B --maxWorkers 1 --config /home/fraz79/projects/paseo-trial-repo/data/orch-f8/tuple.mjs src/talk/block-closing.test.ts -t "wait for one row" 2>&1 | tee /home/fraz79/projects/paseo-trial-repo/data/orch-f8/logs-tuple/run-$i.log > /dev/null &
done
wait
cd /home/fraz79/projects/paseo-trial-repo/data/orch-f8/logs-tuple || exit 1
for f in run-1 run-2 run-3 beside; do
  echo "== $f"
  grep -aoE 'LOADED [a-z]+' $f.log | sort -u
  grep -aoE 'PARK [a-z]+ first=[a-z+]+' $f.log | sort | uniq -c
  grep -aE '  Tests |AssertionError' $f.log | head -8
done
