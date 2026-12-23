set -eu
export TMPDIR="$PWD/data/run3"
cd projects/yaarian/apps/mobile
../../node_modules/.bin/jest --runInBand --roots "$PWD" "$TMPDIR/tests" --modulePaths "$PWD/../../node_modules" "$PWD" --runTestsByPath "$TMPDIR/tests/delta.test.js" "$@"
