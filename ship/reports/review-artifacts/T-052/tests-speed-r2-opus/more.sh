#!/bin/bash
# Part 1: which other test sees mintOnce. Parts 2 and 3: the possible repair of the lock test against the faults. One run at a time.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052spo2_test
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2
V="flock -w 1500 /tmp/yaarian-tests-a.lock $S/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose"
LOCK=(src/calls-keyed-lockcall.test.ts -t "completes at its own commit")
if [ "$1" = 1 ]; then
cd "$S/new/projects/yaarian/services/backend" || exit 1
PLANT=mintOnce $V src/consent-s2a-locks.test.ts src/calls-keyed-lockcall.test.ts src/rooms-s4.test.ts src/calls-keyed-create.test.ts src/cleanup-lock-mode.test.ts src/pr145 src/pr159-astra.test.ts src/consent-v3 > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a42-mintOnce-neighbours-new.log 2>&1
exit 0
fi
cd "$S/fixtry/projects/yaarian/services/backend" || exit 1
if [ "$1" = 2 ]; then
PLANT=rowOnce $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/r01-rowOnce-repair.log 2>&1
PLANT=mintOnce $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/r02-mintOnce-repair.log 2>&1
PLANT=waitFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/r03-waitFirst-repair.log 2>&1
PLANT=waitFirst,twinRefused $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/r04-twinRefused-repair.log 2>&1
else
PLANT= $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/r05-control-repair.log 2>&1
PLANT=slowSpell $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/r06-slowSpell-repair.log 2>&1
PLANT=lateLook $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/r07-lateLook-repair.log 2>&1
PLANT=latePark $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/r08-latePark-repair.log 2>&1
fi
