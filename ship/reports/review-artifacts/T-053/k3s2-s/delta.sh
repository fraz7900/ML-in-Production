set -eu
export TSX_DISABLE_CACHE=1 QUIET=1 TMPDIR="$PWD/data/k3s2-s/tmp"
node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3s2-s/opus.mjs delta:delta delta1:delta::at-9d901670 deltaBase:delta::at-964d5afd mutant:delta:'decision after consecutive':leakDecision
