#!/bin/bash
# The one test with my faults, one run at a time. head = 88f53c44, prev = 170d4a30, base = 92439e08 (test file only).
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend || exit 1
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spr3_test
run() {
  flock -w 1500 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --root . \
    --config ../../../../data/t052-sp-r3/fault.config.mjs src/calls-keyed-lockcall.test.ts -t "completes at its own commit"
}
PLANT= run > ../../../../data/t052-sp-r3/f01-control-head.log 2>&1
PLANT=rowOnce run > ../../../../data/t052-sp-r3/f02-rowOnce-head.log 2>&1
PLANT=slots run > ../../../../data/t052-sp-r3/f03-slots-head.log 2>&1
PLANT=allCalls run > ../../../../data/t052-sp-r3/f04-allCalls-head.log 2>&1
PLANT=oneKey run > ../../../../data/t052-sp-r3/f05-oneKey-head.log 2>&1
PLANT=tablePlain run > ../../../../data/t052-sp-r3/f06-tablePlain-head.log 2>&1
PLANT=tableAlways run > ../../../../data/t052-sp-r3/f07-tableAlways-head.log 2>&1
PLANT=tableOnce run > ../../../../data/t052-sp-r3/f08-tableOnce-head.log 2>&1
PLANT=offExtra run > ../../../../data/t052-sp-r3/f09-offExtra-head.log 2>&1
PLANT=offExtra,rowOnce run > ../../../../data/t052-sp-r3/f10-offExtra-rowOnce-head.log 2>&1
PLANT=short600 run > ../../../../data/t052-sp-r3/f11-short600-head.log 2>&1
TESTSRC=base PLANT=tableOnce run > ../../../../data/t052-sp-r3/f12-tableOnce-base.log 2>&1
TESTSRC=base PLANT=offExtra,rowOnce run > ../../../../data/t052-sp-r3/f13-offExtra-rowOnce-base.log 2>&1
TESTSRC=base PLANT=short600 run > ../../../../data/t052-sp-r3/f14-short600-base.log 2>&1
TESTSRC=prev PLANT=rowOnce run > ../../../../data/t052-sp-r3/f15-rowOnce-prev.log 2>&1
TESTSRC=prev PLANT=tableOnce run > ../../../../data/t052-sp-r3/f16-tableOnce-prev.log 2>&1
TESTSRC=prev PLANT=offExtra,rowOnce run > ../../../../data/t052-sp-r3/f17-offExtra-rowOnce-prev.log 2>&1
echo finished
