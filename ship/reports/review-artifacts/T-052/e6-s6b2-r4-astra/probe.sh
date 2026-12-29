#!/bin/bash
set -eu
D="$PWD/data/t052-s6r4-a"
mkdir -p "$D/tmp"
export TMPDIR="$D/tmp" npm_config_cache="$D/npm" XDG_CACHE_HOME="$D/cache"
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6r4a_test
run_report() {
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/report.test.ts --reporter=verbose "$@"
}
set -o pipefail
test "$(git rev-parse HEAD)" = 30e92209deaf946618467f1f2de5459d41da76e3
cd projects/yaarian/services/backend
status=0
run_report --config "$D/probes.mjs" > ../../../../data/t052-s6r4-a/probes.log 2>&1 || status=$?
echo "Grouped probes exit $status (red expected)"
cd ../../../..
grep -E 'LOADED|✓|×|Error:|Tests  |Test Files' data/t052-s6r4-a/probes.log | head -100 || true
git status --short
