set -eu
export TMPDIR="$PWD/data/k3c1-astra2"
export XDG_CACHE_HOME="$TMPDIR/cache" NODE_COMPILE_CACHE="$TMPDIR/node"
cd projects/yaarian/services/backend
node --import tsx ../../../../data/k3c1-astra2/drop.mts
