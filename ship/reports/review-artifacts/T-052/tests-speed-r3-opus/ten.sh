#!/bin/bash
# The unchanged file at the head, ten times, one run at a time, with the repository's own config.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend || exit 1
run() {
  flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spr3_test \
    ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/calls-keyed-lockcall.test.ts
}
run > ../../../../data/t052-sp-r3/g01.log 2>&1
run > ../../../../data/t052-sp-r3/g02.log 2>&1
run > ../../../../data/t052-sp-r3/g03.log 2>&1
run > ../../../../data/t052-sp-r3/g04.log 2>&1
run > ../../../../data/t052-sp-r3/g05.log 2>&1
run > ../../../../data/t052-sp-r3/g06.log 2>&1
run > ../../../../data/t052-sp-r3/g07.log 2>&1
run > ../../../../data/t052-sp-r3/g08.log 2>&1
run > ../../../../data/t052-sp-r3/g09.log 2>&1
run > ../../../../data/t052-sp-r3/g10.log 2>&1
echo finished
