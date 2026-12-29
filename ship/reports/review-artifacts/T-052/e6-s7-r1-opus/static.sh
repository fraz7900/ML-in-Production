# from projects/yaarian: typecheck, lint of the tracked files of this change, and the guard tests; each behind the lock
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-042-195-review-astra/data/t052-s7-o
flock -w 7000 /tmp/yaarian-tests-a.lock npm run typecheck > "$S/typecheck.log" 2>&1; echo "typecheck exit $?"
git ls-files services/backend packages/shared | grep -E '\.(ts|js|mjs)$' > "$S/tracked.txt"
flock -w 7000 /tmp/yaarian-tests-a.lock xargs -a "$S/tracked.txt" node_modules/.bin/eslint > "$S/lint.log" 2>&1; echo "lint exit $?"
cd services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s7o_test
flock -w 7000 /tmp/yaarian-tests-a.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/email-confirmed-at.test.ts src/lock-sites src/safety/erase/map.test.ts src/safety/erase/f6b-hold.test.ts src/safety/erase/f6d-guards.test.ts src/safety/erase/ended.test.ts src/settings-list.test.ts src/staff/read-shape.test.ts src/accept-marker.test.ts > "$S/guards.log" 2>&1; echo "guards exit $?"
tail -8 "$S/guards.log"; tail -5 "$S/lint.log"; tail -5 "$S/typecheck.log"
