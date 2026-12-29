#!/bin/bash
set -eu
D="$PWD/data/t052-s6r4-a"
mkdir -p "$D/tmp"
export TMPDIR="$D/tmp" npm_config_cache="$D/npm" XDG_CACHE_HOME="$D/cache"
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6r4a_test
run_report() {
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/report.test.ts --reporter=verbose "$@"
}
set -o pipefail
test "$(git rev-parse HEAD)" = 7f1b906194012d1873944ff05f37270638202ff1
cd projects/yaarian
npm run build -w @yaarian/shared 2>&1 | tee ../../data/t052-s6r4-a/shared.log
cd services/backend
status=0
run_report 2>&1 | tee ../../../../data/t052-s6r4-a/a.log || status=1
cd ../../../..
git status --short
test -z "$(git status --short)"
git switch --detach 30e92209deaf946618467f1f2de5459d41da76e3
test "$(git rev-parse HEAD)" = 30e92209deaf946618467f1f2de5459d41da76e3
cd projects/yaarian/services/backend
run_report src/settings-list.test.ts src/talk/readme.test.ts src/auth/account-status.test.ts 2>&1 | tee ../../../../data/t052-s6r4-a/b.log || status=1
cd ../..
npm run typecheck 2>&1 | tee ../../data/t052-s6r4-a/typecheck.log || status=1
npm run lint 2>&1 | tee ../../data/t052-s6r4-a/lint.log || status=1
git status --short
exit "$status"
