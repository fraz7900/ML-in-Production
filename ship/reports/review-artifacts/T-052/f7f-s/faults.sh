set -eu
test "$(git rev-parse HEAD)" = 7a00f44995b7f46e051f014e71902b39d0dc4c5c
unset DATABASE_URL REDIS_URL
trap 'projects/yaarian/node_modules/.bin/tsx data/f7f-s/drop.mjs' EXIT
node data/f7f-s/replay.mjs lost.raw truncated caller miss skew
git diff --exit-code HEAD
git status --short
