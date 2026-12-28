#!/bin/bash
# The lock test with each planted fault. One run at a time. base = 92439e08, old = 6526c6aa, new = 170d4a30.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052spo2_test
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2
BASE=$S/base/projects/yaarian/services/backend
OLD=$S/old/projects/yaarian/services/backend
NEW=$S/new/projects/yaarian/services/backend
V="flock -w 1500 /tmp/yaarian-tests-a.lock $S/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose"
LOCK=(src/calls-keyed-lockcall.test.ts -t "completes at its own commit")

cd "$NEW" || exit 1
PLANT= $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a01-control-new.log 2>&1
PLANT=waitFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a02-waitFirst-new.log 2>&1
PLANT=waitTwice $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a03-waitTwice-new.log 2>&1
PLANT=rowAlways $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a04-rowAlways-new.log 2>&1
PLANT=rowOnce $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a05-rowOnce-new.log 2>&1
PLANT=mintOnce $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a06-mintOnce-new.log 2>&1
PLANT=slowSpell $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a07-slowSpell-new.log 2>&1
PLANT=slowSpell,wrongFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a08-wrongFirst-new.log 2>&1
PLANT=waitFirst,twinRefused $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a09-twinRefused-new.log 2>&1
PLANT=lateLook $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a10-lateLook-new.log 2>&1
PLANT=latePark $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a11-latePark-new.log 2>&1
PLANT=slowV $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a12-slowV-new.log 2>&1

cd "$OLD" || exit 1
PLANT=waitFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a21-waitFirst-old.log 2>&1
PLANT=waitTwice $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a22-waitTwice-old.log 2>&1
PLANT=rowOnce $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a23-rowOnce-old.log 2>&1
PLANT=slowSpell,wrongFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a24-wrongFirst-old.log 2>&1
PLANT=lateLook $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a25-lateLook-old.log 2>&1
PLANT=latePark $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a26-latePark-old.log 2>&1

cd "$BASE" || exit 1
PLANT= $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a31-control-base.log 2>&1
PLANT=rowOnce $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a32-rowOnce-base.log 2>&1
PLANT=mintOnce $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a33-mintOnce-base.log 2>&1
PLANT=waitFirst,twinRefused $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a34-twinRefused-base.log 2>&1
PLANT=lateLook $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a35-lateLook-base.log 2>&1
PLANT=latePark $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a36-latePark-base.log 2>&1
# Does another test of the consent locks see the wait that this one may let pass?
cd "$NEW" || exit 1
PLANT=rowOnce $V src/consent-s2a-locks.test.ts src/calls-keyed-lockcall.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/a41-rowOnce-neighbours-new.log 2>&1
echo done
