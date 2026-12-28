#!/bin/bash
# build.test.ts: a build that fails, and a build slower than the hook's limit; what is left behind. Then the times of the lock test.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052spo2_test
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2
export TMPDIR=$S/tmp
V="flock -w 1500 /tmp/yaarian-tests-a.lock $S/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose"
mkdir -p "$TMPDIR"
echo "before"; node "$S/dbs.mjs"; ls "$TMPDIR"
cd "$S/plain/projects/yaarian/services/backend" || exit 1
$V src/build.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/b01-failed-build-new.log 2>&1
echo "failed build, exit $?"; node "$S/dbs.mjs"; ls "$TMPDIR"
cd "$S/slowbuild/projects/yaarian/services/backend" || exit 1
$V src/build.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/b02-slow-build-new.log 2>&1
echo "slow build new, exit $?"; node "$S/dbs.mjs"; ls "$TMPDIR"
cd "$S/slowbuild-base/projects/yaarian/services/backend" || exit 1
$V src/build.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/b03-slow-build-base.log 2>&1
echo "slow build base, exit $?"; node "$S/dbs.mjs"; ls "$TMPDIR"
cd "$S/freq/projects/yaarian/services/backend" || exit 1
$V src/calls-keyed-lockcall.test.ts -t "completes at its own commit" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/b04-times.log 2>&1
echo "times, exit $?"
