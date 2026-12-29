# run from projects/yaarian/services/backend: the corrected tests and the two static guards, then planted fault 13
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7_test
run() {
  flock -w 1500 /tmp/yaarian-tests-b.lock env "$@"
}
vt=../../node_modules/.bin/vitest
m=src/safety/erase/s7-model.test.ts
run "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" src/safety/erase/ended.test.ts src/safety/erase/f6b-hold.test.ts > ../../../../data/t052-s7/point1.log 2>&1; echo "point1 exit $?"
run S7_FAULT=13 "$vt" run --no-fsModuleCache --maxWorkers 2 "$m" -t "finishes an account" > ../../../../data/t052-s7/fault13.log 2>&1; echo "fault13 exit $?"
