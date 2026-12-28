#!/bin/bash
# command.test.ts and codes.test.ts with each planted fault, in parts (argument 1 to 3). One run at a time.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052spo2_test
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2
OLD=$S/old/projects/yaarian/services/backend
NEW=$S/new/projects/yaarian/services/backend
V="flock -w 1500 /tmp/yaarian-tests-a.lock $S/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose"
CMD=(src/staff/command.test.ts -t "says unsure when the COMMIT got|the connection breaks")
CODES=(src/staff/codes.test.ts -t "creates an unlinked code and writes")

cd "$NEW" || exit 1
if [ "$1" = 1 ]; then
PLANT=oddDone $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c03-oddDone-new.log 2>&1
PLANT=slowEnd,lateDone $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c04-lateDone-new.log 2>&1
PLANT=oddStored $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c05-oddStored-new.log 2>&1
PLANT=evenStored $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c06-evenStored-new.log 2>&1
elif [ "$1" = 2 ]; then
PLANT=oddWord $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c07-oddWord-new.log 2>&1
PLANT=evenWord $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c08-evenWord-new.log 2>&1
PLANT=oddLater $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c09-oddLater-new.log 2>&1
PLANT=evenLater $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c10-evenLater-new.log 2>&1
cd "$OLD" || exit 1
PLANT=evenStored $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c24-evenStored-old.log 2>&1
else
PLANT=slowWork $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c02-slowWork-new.log 2>&1
PLANT=leak $V "${CODES[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c11-leak-new.log 2>&1
PLANT=leak,slowTest $V "${CODES[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-sp-r2/c12-leak-slowTest-new.log 2>&1
fi
echo done
