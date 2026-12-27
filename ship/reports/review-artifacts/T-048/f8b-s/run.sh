set -eu
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here/../../projects/yaarian/apps/mobile"
export REVIEW="$1" EXTRA="$2"
shift 2
../../node_modules/.bin/jest --config "$here/jest.config.js" --no-cache --runInBand --runTestsByPath "$@"
