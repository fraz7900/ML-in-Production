#!/bin/bash
# run.sh <name of the run> <FAULTS list> [vitest filter, e.g. -t "seed"]: one vitest run, two workers, a json and a log.
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus
S=$W/data/t052-s7r2-o
cd $W/projects/yaarian/services/backend
NAME=$1
export FAULTS=$2
shift 2
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r2o_test S7R2_W=$S/watcher.json
${PREFIX:-} ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config $S/faults.config.mjs --reporter=verbose "$@" > $S/$NAME.log 2>&1
echo "$NAME exit $?"
node $S/show.mjs $S/$NAME.log
