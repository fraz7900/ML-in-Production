# Everything at S6b2b's head, in one turn of the lock. Run from services/backend.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s6r3o_test
D=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-042-195-review-opus/data/t052-s6r3-o
E=src/safety/erase
git rev-parse HEAD
npm --prefix ../.. run build -w @yaarian/shared > "$D/build.log" 2>&1
echo "build exit $?"
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src $E/report.test.ts $E/app-wiring.test.ts \
  $E/f6b.test.ts $E/f6d.test.ts src/talk/readme.test.ts src/auth/account-status.test.ts src/settings-list.test.ts > "$D/tests-b.log" 2>&1
echo "tests exit $?"
# The two walks mostly wait for the server's first minute, so they run beside typecheck and lint.
node --import tsx "$D/walk.mjs" off > "$D/walk-off.log" 2>&1 &
off=$!
node --import tsx "$D/walk.mjs" all > "$D/walk-all.log" 2>&1 &
all=$!
npm --prefix ../.. run typecheck > "$D/typecheck.log" 2>&1
echo "typecheck exit $?"
npm --prefix ../.. run lint > "$D/lint.log" 2>&1
echo "lint exit $?"
wait $off; echo "walk off exit $?"
wait $all; echo "walk all exit $?"
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config "$D/faults.config.mjs" > "$D/faults.log" 2>&1
echo "faults exit $? (red is wanted)"
git switch --quiet --detach c81e1dad3c8651953a1650fff163722338a6f5f9 || exit 1
git rev-parse HEAD
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src $E/report.test.ts $E/f6d.test.ts > "$D/tests-a.log" 2>&1
echo "tests at S6b2a2 exit $?"
