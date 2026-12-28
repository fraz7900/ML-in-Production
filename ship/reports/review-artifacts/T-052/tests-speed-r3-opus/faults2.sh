#!/bin/bash
# Second set. repair = the head's test file with idler switched off, as V is (one line).
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend || exit 1
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spr3_test
run() {
  flock -w 1500 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --root . \
    --config ../../../../data/t052-sp-r3/fault.config.mjs src/calls-keyed-lockcall.test.ts -t "completes at its own commit"
}
PLANT=tableMet run > ../../../../data/t052-sp-r3/k01-tableMet-head.log 2>&1
TESTSRC=base PLANT=tableMet run > ../../../../data/t052-sp-r3/k02-tableMet-base.log 2>&1
TESTSRC=prev PLANT=tableMet run > ../../../../data/t052-sp-r3/k03-tableMet-prev.log 2>&1
PLANT=friendWait run > ../../../../data/t052-sp-r3/k04-friendWait-head.log 2>&1
PLANT=friendWait,latePark run > ../../../../data/t052-sp-r3/k05-friendWait-latePark-head.log 2>&1
PLANT=latePark run > ../../../../data/t052-sp-r3/k06-latePark-head.log 2>&1
TESTSRC=repair PLANT=offExtra,rowOnce run > ../../../../data/t052-sp-r3/k07-offExtra-rowOnce-repair.log 2>&1
TESTSRC=repair PLANT=offExtra run > ../../../../data/t052-sp-r3/k08-offExtra-repair.log 2>&1
TESTSRC=repair PLANT=rowOnce run > ../../../../data/t052-sp-r3/k09-rowOnce-repair.log 2>&1
TESTSRC=repair PLANT= run > ../../../../data/t052-sp-r3/k10-control-repair.log 2>&1
echo finished
