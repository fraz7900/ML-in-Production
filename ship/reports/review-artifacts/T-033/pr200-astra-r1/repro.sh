set -eu
D="$(cd "$(dirname "$0")" && pwd)"
cd "$D/../../projects/yaarian/apps/mobile"
../../node_modules/.bin/jest --runInBand --cacheDirectory="$D/cache" --roots "$PWD" "$D/tests" --modulePaths "$PWD/../../node_modules" --runTestsByPath "$D/tests/review.test.js"
