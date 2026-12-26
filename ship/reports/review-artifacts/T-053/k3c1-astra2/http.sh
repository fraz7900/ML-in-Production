set -eu
export TMPDIR="$PWD/data/k3c1-astra2"
export XDG_CACHE_HOME="$TMPDIR/cache" NODE_COMPILE_CACHE="$TMPDIR/node"
export YAARIAN_TEST_DATABASE=yaarian_k3c1s_test NODE_ENV=test
unset DATABASE_URL REDIS_URL
cd projects/yaarian/services/backend
node --import tsx ../../../../data/k3c1-astra2/http.mts primary > ../../../../data/k3c1-astra2/primary.log
node --import tsx ../../../../data/k3c1-astra2/http.mts secondary > ../../../../data/k3c1-astra2/secondary.log
