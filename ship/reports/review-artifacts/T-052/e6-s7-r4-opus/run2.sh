# Run by: flock -w 7000 /tmp/yaarian-tests-b.lock bash <this file>. Every project here is meant to be red, but for none.
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra
cd "$W/projects/yaarian/services/backend" || exit 1
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052s7r4o_test
RUN=new:doHeld:cases,new:callRaise:cases,new:replicaGoOn:model,new:replicaConsent:model,new:microPlain:model,new:microPair:model,new:cancelled:cases,new:clockNeighbour:cases,new:moveWrites:cases,new:moveNoReplica:cases ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/t052-s7r4-o/faults.config.mjs > "$W/data/t052-s7r4-o/new.log" 2>&1
echo "new $?"
RUN=new:chain:cases,new:goBack:model,new:undone:model,new:bio:worlds,new:profileLate:cases,new:latestEnd:cases,new:usedClosedDeclined:cases ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/t052-s7r4-o/faults.config.mjs > "$W/data/t052-s7r4-o/earlier.log" 2>&1
echo "earlier $?"
