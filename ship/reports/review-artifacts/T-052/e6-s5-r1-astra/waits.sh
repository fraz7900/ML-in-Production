set -eu
cd projects/yaarian/services/backend
export YAARIAN_TEST_DATABASE=yaarian_t052s5a_test YAARIAN_DB_TESTS=1
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s5-a/probe.config.mts --reporter=verbose waits.test.ts compare.test.ts > ../../../../data/t052-s5-a/waits.log 2>&1
