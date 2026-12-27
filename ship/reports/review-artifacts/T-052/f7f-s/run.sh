set -eu
test "$(git rev-parse HEAD)" = 7a00f44995b7f46e051f014e71902b39d0dc4c5c
unset DATABASE_URL REDIS_URL
export YAARIAN_TEST_DATABASE=yaarian_f7fs_test YAARIAN_DB_TESTS=1
(cd projects/yaarian && npm run typecheck) > data/f7f-s/types.log 2>&1
(cd projects/yaarian && npm run lint) > data/f7f-s/lint.log 2>&1
trap 'projects/yaarian/node_modules/.bin/tsx data/f7f-s/drop.mjs' EXIT
(cd projects/yaarian/services/backend && ../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache --reporter=verbose src/safety/erase/f7-clock.test.ts src/safety/erase/f7-story.test.ts) > data/f7f-s/clean.log 2>&1
node data/f7f-s/replay.mjs lost.raw truncated caller miss skew
git diff --exit-code HEAD
git status --short
