#!/bin/bash
# One test run after the other, never two at once. Run from services/backend. Starts at 09:05 at the earliest.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052spo_test
until [ "$(date +%H%M)" -ge 0905 ]; do sleep 2; done
B=data/t052-sp-o/base/projects/yaarian/services/backend/src
H=data/t052-sp-o/head/projects/yaarian/services/backend/src
V="../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose"
MAIN="$B/staff/command.test.ts $H/staff/command.test.ts $B/staff/rest.test.ts $H/staff/rest.test.ts $B/calls-keyed-lockcall.test.ts $H/calls-keyed-lockcall.test.ts"
EAR="$B/staff/k3c1b.test.ts $H/staff/k3c1b.test.ts"
SLOT="$B/admission.test.ts $H/admission.test.ts $B/staff/codes.test.ts $H/staff/codes.test.ts"
T="says unsure when the COMMIT got|the connection breaks|800 barred|completes at its own commit"
E="tells the other person once: .* by staff close"
S="P4 one viewer can|creates an unlinked code and writes"
date
PLANT= $V $MAIN $EAR $SLOT -t "$T|$E|$S" > data/t052-sp-o/10-control-no-fault.log 2>&1
PLANT=oddDone,sleep1,waitFirst,ear $V $MAIN $EAR -t "$T|$E" > data/t052-sp-o/11-oddDone-sleep1-waitFirst-ear.log 2>&1
PLANT=slowEnd,lateDone,quadratic,lockMint $V $MAIN -t "$T" > data/t052-sp-o/12-lateDone-quadratic-lockMint.log 2>&1
PLANT=slowEnd,heavyComment,lockRow $V $MAIN -t "$T" > data/t052-sp-o/13-slowEnd-heavyComment-lockRow.log 2>&1
PLANT=slowWork,sleep3,waitAlways $V $MAIN -t "$T" > data/t052-sp-o/14-slowWork-sleep3-waitAlways.log 2>&1
PLANT=heavySeen $V $B/staff/rest.test.ts $H/staff/rest.test.ts -t "$T" > data/t052-sp-o/15-heavySeen.log 2>&1
PLANT=lateSlot,hold20 $V $SLOT -t "$S" > data/t052-sp-o/16-lateSlot-hold20.log 2>&1
PLANT=noSlot,leak $V $SLOT -t "$S" > data/t052-sp-o/17-noSlot-leak.log 2>&1
date
