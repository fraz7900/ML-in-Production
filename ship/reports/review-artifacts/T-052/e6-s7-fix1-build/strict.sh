# run from projects/yaarian/services/backend: the S7 file with strict erase_late and one seed, then faults 3 and 7
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7_test
run() {
  flock -w 1500 /tmp/yaarian-tests-b.lock env "$@"
}
vt=../../node_modules/.bin/vitest
m=src/safety/erase/s7-model.test.ts
run "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" > ../../../../data/t052-s7/strict1.log 2>&1; echo "strict1 exit $?"
run S7_FAULT=3 "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" -t "seed 1 " > ../../../../data/t052-s7/strict-fault3.log 2>&1; echo "fault3 exit $?"
run S7_FAULT=7 "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" -t "seed 1 " > ../../../../data/t052-s7/strict-fault7.log 2>&1; echo "fault7 exit $?"
