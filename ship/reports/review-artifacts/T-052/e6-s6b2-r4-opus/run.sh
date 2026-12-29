# Everything, in one turn of lock B. Run from projects/yaarian/services/backend.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s6r4o_test
E=src/safety/erase
date; git rev-parse HEAD
npm --prefix ../.. run build -w @yaarian/shared > ../../../../data/t052-s6r4-o/build.log 2>&1
echo "build exit $?"
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src $E/report.test.ts src/talk/readme.test.ts \
  src/auth/account-status.test.ts src/settings-list.test.ts > ../../../../data/t052-s6r4-o/tests-b.log 2>&1
echo "tests at S6b2b exit $?"
npm --prefix ../.. run typecheck > ../../../../data/t052-s6r4-o/typecheck.log 2>&1
echo "typecheck exit $?"
npm --prefix ../.. run lint > ../../../../data/t052-s6r4-o/lint.log 2>&1
echo "lint exit $?"
node --import tsx ../../../../data/t052-s6r4-o/probes.mjs > ../../../../data/t052-s6r4-o/probes.log 2>&1
echo "probes exit $?"
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --silent=false --reporter=verbose --hideSkippedTests \
  --config ../../../../data/t052-s6r4-o/faults.config.mjs > ../../../../data/t052-s6r4-o/faults.log 2>&1
echo "faults exit $? (red is wanted)"
git switch --quiet --detach 7f1b906194012d1873944ff05f37270638202ff1 || exit 1
git rev-parse HEAD
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src $E/report.test.ts > ../../../../data/t052-s6r4-o/tests-a.log 2>&1
echo "tests at S6b2a2 exit $?"
git switch --quiet --detach 30e92209deaf946618467f1f2de5459d41da76e3
git rev-parse HEAD; date
