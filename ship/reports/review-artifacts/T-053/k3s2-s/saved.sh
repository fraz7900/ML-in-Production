set -eu
export TSX_DISABLE_CACHE=1 QUIET=1 TMPDIR="$PWD/data/k3s2-s/tmp"
mkdir -p data/k3s2-s/tmp
node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3s2-s/runner.mjs clean verify:verify previous:verify::base bio:::repeatBio
node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3s2-s/opus.mjs round1:verify::at-9d901670 notice:notice people:people tests1:::at-9d901670:k3s-menu testsbase:::at-964d5afd:k3s-menu newest:::newestByTime:k3s-menu empty:::emptyPairOpensFinal:k3s-menu dropped:::dropsAllKept:k3s-menu first:::keepsFirstOnly:k3s-menu leak:::leakDecision:k3s-menu
