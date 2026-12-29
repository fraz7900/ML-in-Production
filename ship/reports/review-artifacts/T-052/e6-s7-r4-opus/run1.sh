# Run by: flock -w 7000 /tmp/yaarian-tests-b.lock bash <this file>. No set -e: the fault group is meant to be red.
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra
cd "$W/projects/yaarian" || exit 1
npm run build -w @yaarian/shared > "$W/data/t052-s7r4-o/build.log" 2>&1
echo "build $?"
npm run typecheck > "$W/data/t052-s7r4-o/typecheck.log" 2>&1
echo "typecheck $?"
cd services/backend || exit 1
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052s7r4o_test
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/s7-model.test.ts src/safety/erase/s7-worlds.test.ts src/safety/erase/s7-cases.test.ts > "$W/data/t052-s7r4-o/healthy.log" 2>&1
echo "healthy $?"
RUN=new:none:unit,old:none:unit ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 1 --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/t052-s7r4-o/faults.config.mjs > "$W/data/t052-s7r4-o/unit.log" 2>&1
echo "unit $?"
RUN=old:doHeld:cases,old:callRaise:cases,old:replicaGoOn:model,old:replicaConsent:model,old:microPlain:model,old:cancelled:cases,old:moveNoReplica:cases ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/t052-s7r4-o/faults.config.mjs > "$W/data/t052-s7r4-o/old.log" 2>&1
echo "old $? (green wanted, but for moveNoReplica)"
