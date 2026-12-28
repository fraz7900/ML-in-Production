#!/usr/bin/env bash
# One job of the review, by name; the caller starts at most two at a time, each with one worker.
set -uo pipefail
set -o noclobber
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend || exit 1
export YAARIAN_TEST_DATABASE=yaarian_t052s4o2_test
VITEST="../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --reporter=verbose --silent=false"
CONFIG=../../../../data/t052-s4-o2/vitest.config.mts
STEP=src/safety/erase/consent-step.test.ts
CAUGHT='rolls back when|changes nothing of the last group|keeps another pair|leaves no part'
case "$1" in
  clock-head) SCRATCH=1 $VITEST --config $CONFIG clock > ../../../../data/t052-s4-o2/v-clock-head.log 2>&1 ;;
  cost-head) SCRATCH=1 $VITEST --config $CONFIG cost > ../../../../data/t052-s4-o2/v-cost-head.log 2>&1 ;;
  clock-control) SCRATCH=1 FAULT=no_question $VITEST --config $CONFIG clock > ../../../../data/t052-s4-o2/v-clock-control.log 2>&1 ;;
  tables_only) FAULT=tables_only $VITEST --config $CONFIG $STEP -t "$CAUGHT" > ../../../../data/t052-s4-o2/fault-tables_only.log 2>&1 ;;
  only_if_changed) FAULT=only_if_changed $VITEST --config $CONFIG $STEP -t "$CAUGHT" > ../../../../data/t052-s4-o2/fault-only_if_changed.log 2>&1 ;;
  swallow_all) FAULT=swallow_all $VITEST --config $CONFIG $STEP -t "$CAUGHT" > ../../../../data/t052-s4-o2/fault-swallow_all.log 2>&1 ;;
  helper_one_link) FAULT=helper_one_link $VITEST --config $CONFIG $STEP -t 'goes before or after|erases what a v3|unrelated lock chain' > ../../../../data/t052-s4-o2/fault-helper_one_link.log 2>&1 ;;
  order-1) $VITEST $STEP -t 'goes before or after|erases what a v3|unrelated lock chain' > ../../../../data/t052-s4-o2/order-1.log 2>&1 ;;
  order-2) $VITEST $STEP -t 'goes before or after|erases what a v3|unrelated lock chain' > ../../../../data/t052-s4-o2/order-2.log 2>&1 ;;
  order-3) $VITEST $STEP -t 'goes before or after|erases what a v3|unrelated lock chain' > ../../../../data/t052-s4-o2/order-3.log 2>&1 ;;
  erase-1) $VITEST src/safety/erase --shard=1/2 > ../../../../data/t052-s4-o2/erase-1.log 2>&1 ;;
  erase-2) $VITEST src/safety/erase --shard=2/2 > ../../../../data/t052-s4-o2/erase-2.log 2>&1 ;;
  locks) $VITEST src/lock-sites > ../../../../data/t052-s4-o2/locks.log 2>&1 ;;
  typecheck) npm --prefix ../.. run typecheck > ../../../../data/t052-s4-o2/typecheck.log 2>&1 ;;
  lint) npm --prefix ../.. run lint > ../../../../data/t052-s4-o2/lint.log 2>&1 ;;
  cost-head-2) SCRATCH=1 $VITEST --config $CONFIG cost > ../../../../data/t052-s4-o2/v-cost-head-2.log 2>&1 ;;
  *) echo "unknown job $1"; exit 2 ;;
esac
echo "$1 exit $?"
