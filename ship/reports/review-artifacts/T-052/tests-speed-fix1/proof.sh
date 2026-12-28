#!/bin/bash
# T-052 fix pass 1: each planted fault against the old tests (6526c6aa) and the new (93f9f6f8). One run at a time.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052sp_test
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2
OLD=$S/old/projects/yaarian/services/backend
NEW=$S/new/projects/yaarian/services/backend
V="$S/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose"
CMD=(src/staff/command.test.ts -t "says unsure when the COMMIT got|the connection breaks")
LOCK=(src/calls-keyed-lockcall.test.ts -t "completes at its own commit")
CODES=(src/staff/codes.test.ts -t "creates an unlinked code and writes")
REST=(src/staff/rest.test.ts -t "800 barred")
ALL=(src/staff/command.test.ts src/calls-keyed-lockcall.test.ts src/staff/codes.test.ts src/staff/rest.test.ts -t "says unsure when the COMMIT got|the connection breaks|completes at its own commit|creates an unlinked code and writes|800 barred")

cd "$OLD"; PLANT= $V "${ALL[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f01-control-old.log 2>&1
cd "$NEW"; PLANT= $V "${ALL[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f02-control-new.log 2>&1

cd "$OLD"; PLANT=oddDone $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f03-oddDone-old.log 2>&1
cd "$NEW"; PLANT=oddDone $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f04-oddDone-new.log 2>&1
cd "$OLD"; PLANT=slowEnd,lateDone $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f05-lateDone-old.log 2>&1
cd "$NEW"; PLANT=slowEnd,lateDone $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f06-lateDone-new.log 2>&1
cd "$NEW"; PLANT=slowEnd $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f07-slowEnd-new.log 2>&1
cd "$NEW"; PLANT=slowWork $V "${CMD[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f08-slowWork-new.log 2>&1

cd "$OLD"; PLANT=waitFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f09-waitFirst-old.log 2>&1
cd "$NEW"; PLANT=waitFirst $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f10-waitFirst-new.log 2>&1
cd "$OLD"; PLANT=waitAlways $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f11-waitAlways-old.log 2>&1
cd "$NEW"; PLANT=waitAlways $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f12-waitAlways-new.log 2>&1
cd "$OLD"; PLANT=lockRow $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f13-lockRow-old.log 2>&1
cd "$NEW"; PLANT=lockRow $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f14-lockRow-new.log 2>&1
cd "$OLD"; PLANT=lockMint $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f15-lockMint-old.log 2>&1
cd "$NEW"; PLANT=lockMint $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f16-lockMint-new.log 2>&1
cd "$OLD"; PLANT=slowMint $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f17-slowMint-old.log 2>&1
cd "$NEW"; PLANT=slowMint $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f18-slowMint-new.log 2>&1
cd "$OLD"; PLANT=slowV $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f19-slowV-old.log 2>&1
cd "$NEW"; PLANT=slowV $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f20-slowV-new.log 2>&1
cd "$OLD"; PLANT=slowSpell $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f21-slowSpell-old.log 2>&1
cd "$NEW"; PLANT=slowSpell $V "${LOCK[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f22-slowSpell-new.log 2>&1

cd "$OLD"; PLANT=leak $V "${CODES[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f23-leak-old.log 2>&1
cd "$NEW"; PLANT=leak $V "${CODES[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f24-leak-new.log 2>&1
cd "$OLD"; PLANT=slowClear $V "${CODES[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f25-slowClear-old.log 2>&1
cd "$NEW"; PLANT=slowClear $V "${CODES[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f26-slowClear-new.log 2>&1

cd "$OLD"; PLANT=heavyComment $V "${REST[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f27-heavyComment-old.log 2>&1
cd "$NEW"; PLANT=heavyComment $V "${REST[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f28-heavyComment-new.log 2>&1
cd "$OLD"; PLANT=heavySeen $V "${REST[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f29-heavySeen-old.log 2>&1
cd "$NEW"; PLANT=heavySeen $V "${REST[@]}" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-sp2/f30-heavySeen-new.log 2>&1
echo done
