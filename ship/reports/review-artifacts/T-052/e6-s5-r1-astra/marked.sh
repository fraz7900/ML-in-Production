set -eu
bash data/t052-s5-a/observed.sh
cd projects/yaarian/services/backend
export YAARIAN_TEST_DATABASE=yaarian_t052s5a_test YAARIAN_DB_TESTS=1
S5_PLANT=staleInbox ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --reporter=verbose --config ../../../../data/t052-s5-a/marked.config.mts src/safety/erase/call-step.test.ts > ../../../../data/t052-s5-a/m-stale-verbose.log 2>&1
S5_PLANT=fake23503 ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --reporter=verbose --config ../../../../data/t052-s5-a/marked.config.mts src/safety/erase/call-step.test.ts > ../../../../data/t052-s5-a/m-fk-verbose.log 2>&1
