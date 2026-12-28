set -u
export YAARIAN_TEST_DATABASE=yaarian_t052s2ar2a_test
export YAARIAN_DB_TESTS=1
FAULT=received ../../node_modules/.bin/vitest run --config ../../../../data/t052-s2ar2-a/vitest.config.mjs --maxWorkers=1 --no-fsModuleCache src/safety/erase/report-call-facts.test.ts > ../../../../data/t052-s2ar2-a/loaded.log 2>&1
PROBE=1 ../../node_modules/.bin/vitest run --config ../../../../data/t052-s2ar2-a/vitest.config.mjs --maxWorkers=1 --no-fsModuleCache --reporter=verbose -t 'both directions|unauthorized' > ../../../../data/t052-s2ar2-a/retry.log 2>&1
