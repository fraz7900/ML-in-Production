set -eu
export YAARIAN_TEST_DATABASE=yaarian_t052s2ar2a_test
export YAARIAN_DB_TESTS=1
export PROBE=1
../../node_modules/.bin/vitest run --config ../../../../data/t052-s2ar2-a/vitest.config.mjs --maxWorkers=1 --no-fsModuleCache --reporter=verbose > ../../../../data/t052-s2ar2-a/probe.log 2>&1
