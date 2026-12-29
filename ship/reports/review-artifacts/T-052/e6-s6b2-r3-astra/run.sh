set -euo pipefail
test "$(git rev-parse HEAD)" = c81e1dad3c8651953a1650fff163722338a6f5f9
cd projects/yaarian
flock -w 7000 /tmp/yaarian-tests-b.lock npm run build -w @yaarian/shared
cd services/backend
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6r3a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/{report,f6d}.test.ts --reporter=verbose 2>&1 | tee ../../../../data/t052-s6r3-a/a.log
cd ../../../..
git status --short
test -z "$(git status --short)"
git switch --detach fc9b9c7d445d7008181e3271a36ba603330179a2
git rev-parse HEAD
cd projects/yaarian/services/backend
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6r3a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/{report,f6d,app-wiring,f6b}.test.ts src/{settings-list,talk/readme,auth/account-status}.test.ts --reporter=verbose 2>&1 | tee ../../../../data/t052-s6r3-a/b.log
cd ../..
flock -w 7000 /tmp/yaarian-tests-b.lock npm run typecheck 2>&1 | tee ../../data/t052-s6r3-a/typecheck.log
flock -w 7000 /tmp/yaarian-tests-b.lock npm run lint 2>&1 | tee ../../data/t052-s6r3-a/lint.log
