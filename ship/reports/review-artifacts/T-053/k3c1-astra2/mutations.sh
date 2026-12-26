set -eu
export TMPDIR="$PWD/data/k3c1-astra2"
export XDG_CACHE_HOME="$TMPDIR/cache" NODE_COMPILE_CACHE="$TMPDIR/node"
export YAARIAN_TEST_DATABASE=yaarian_k3c1s_test YAARIAN_DB_TESTS=1
unset DATABASE_URL REDIS_URL
cd projects/yaarian/services/backend
node ../../../../data/k3c1-astra2/mutations.mjs > ../../../../data/k3c1-astra2/mutations.log
