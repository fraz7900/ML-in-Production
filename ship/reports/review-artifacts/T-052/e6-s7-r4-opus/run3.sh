# Run by: flock -w 7000 /tmp/yaarian-tests-b.lock bash <this file>.
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra
cd "$W/projects/yaarian/services/backend" || exit 1
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_DB_TESTS=1
export YAARIAN_TEST_DATABASE=yaarian_t052s7r4o_test
RUN=new:moveNoReplica:model,new:exemptBoth:cases,new:exemptBothFault:cases ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/t052-s7r4-o/faults.config.mjs > "$W/data/t052-s7r4-o/replica.log" 2>&1
echo "replica $?"
