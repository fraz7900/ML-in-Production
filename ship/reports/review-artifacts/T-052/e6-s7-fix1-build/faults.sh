# run from projects/yaarian/services/backend; S7_FAULT=0 is the control (nothing planted)
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7_test
one() {
  flock -w 1500 /tmp/yaarian-tests-b.lock env S7_FAULT="$1" ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/safety/erase/s7-model.test.ts -t "seed 1 "
}
one 0 > ../../../../data/t052-s7/fault0.log 2>&1; echo "0 exit $?"
one 1 > ../../../../data/t052-s7/fault1.log 2>&1; echo "1 exit $?"
one 2 > ../../../../data/t052-s7/fault2.log 2>&1; echo "2 exit $?"
one 3 > ../../../../data/t052-s7/fault3.log 2>&1; echo "3 exit $?"
one 4 > ../../../../data/t052-s7/fault4.log 2>&1; echo "4 exit $?"
one 5 > ../../../../data/t052-s7/fault5.log 2>&1; echo "5 exit $?"
one 6 > ../../../../data/t052-s7/fault6.log 2>&1; echo "6 exit $?"
one 7 > ../../../../data/t052-s7/fault7.log 2>&1; echo "7 exit $?"
one 8 > ../../../../data/t052-s7/fault8.log 2>&1; echo "8 exit $?"
one 9 > ../../../../data/t052-s7/fault9.log 2>&1; echo "9 exit $?"
one 10 > ../../../../data/t052-s7/fault10.log 2>&1; echo "10 exit $?"
one 11 > ../../../../data/t052-s7/fault11.log 2>&1; echo "11 exit $?"
one 12 > ../../../../data/t052-s7/fault12.log 2>&1; echo "12 exit $?"
