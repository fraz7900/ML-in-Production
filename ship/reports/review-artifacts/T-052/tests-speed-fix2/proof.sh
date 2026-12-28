#!/bin/bash
# The lock test with each planted fault. One run at a time. old = 170d4a30, new = 88f53c44.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052sp_test
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3
V="flock -w 1500 /tmp/yaarian-tests-a.lock $S/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose"
LOCK=(src/calls-keyed-lockcall.test.ts -t "completes at its own commit")

cd "$S/old/projects/yaarian/services/backend" || exit 1
PLANT= $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o01-control.log 2>&1
PLANT=mintOnce $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o02-mintOnce.log 2>&1
PLANT=rowOnce $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o03-rowOnce.log 2>&1
PLANT=waitFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o04-waitFirst.log 2>&1
PLANT=waitTwice $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o05-waitTwice.log 2>&1
PLANT=rowAlways $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o06-rowAlways.log 2>&1
PLANT=lockMint $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o07-lockMint.log 2>&1
PLANT=lockRow $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o08-lockRow.log 2>&1
PLANT=slowSpell $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o09-slowSpell.log 2>&1
PLANT=lateLook $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o10-lateLook.log 2>&1
PLANT=latePark $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o11-latePark.log 2>&1
PLANT=waitFirst,twinRefused $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o12-twinRefused.log 2>&1
PLANT=slowV $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o13-slowV.log 2>&1
PLANT=slowMint $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o14-slowMint.log 2>&1
PLANT=slowSpell,wrongFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/o15-wrongFirst.log 2>&1

cd "$S/new/projects/yaarian/services/backend" || exit 1
PLANT= $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n01-control.log 2>&1
PLANT=mintOnce $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n02-mintOnce.log 2>&1
PLANT=rowOnce $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n03-rowOnce.log 2>&1
PLANT=waitFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n04-waitFirst.log 2>&1
PLANT=waitTwice $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n05-waitTwice.log 2>&1
PLANT=rowAlways $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n06-rowAlways.log 2>&1
PLANT=lockMint $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n07-lockMint.log 2>&1
PLANT=lockRow $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n08-lockRow.log 2>&1
PLANT=slowSpell $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n09-slowSpell.log 2>&1
PLANT=lateLook $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n10-lateLook.log 2>&1
PLANT=latePark $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n11-latePark.log 2>&1
PLANT=waitFirst,twinRefused $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n12-twinRefused.log 2>&1
PLANT=slowV $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n13-slowV.log 2>&1
PLANT=slowMint $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n14-slowMint.log 2>&1
PLANT=slowSpell,wrongFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp3/n15-wrongFirst.log 2>&1
echo done
