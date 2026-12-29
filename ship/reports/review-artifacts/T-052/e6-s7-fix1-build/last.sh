# run from projects/yaarian/services/backend on the final head: the whole S7 file twice more, then 20 seeds
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7_test
run() {
  flock -w 1500 /tmp/yaarian-tests-b.lock env "$@"
}
vt=../../node_modules/.bin/vitest
m=src/safety/erase/s7-model.test.ts
run "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" > ../../../../data/t052-s7/final1.log 2>&1; echo "final1 exit $?"
run "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" > ../../../../data/t052-s7/final2.log 2>&1; echo "final2 exit $?"
run S7_SEEDS=20 "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" -t "seed " > ../../../../data/t052-s7/final-seeds20.log 2>&1; echo "final-seeds20 exit $?"
