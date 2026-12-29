# run from projects/yaarian/services/backend: three runs of the seeded tests, then safety and lock sites, then 20 seeds
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7_test
run() {
  flock -w 1500 /tmp/yaarian-tests-b.lock env "$@"
}
vt=../../node_modules/.bin/vitest
m=src/safety/erase/s7-model.test.ts
run "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" -t "seed " > ../../../../data/t052-s7/green1.log 2>&1; echo "green1 exit $?"
run "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" -t "seed " > ../../../../data/t052-s7/green2.log 2>&1; echo "green2 exit $?"
run "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" -t "seed " > ../../../../data/t052-s7/green3.log 2>&1; echo "green3 exit $?"
run "$vt" run --no-fsModuleCache --maxWorkers 2 src/safety src/lock-sites > ../../../../data/t052-s7/safety.log 2>&1; echo "safety exit $?"
run S7_SEEDS=20 "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" -t "seed " > ../../../../data/t052-s7/seeds20.log 2>&1; echo "seeds20 exit $?"
