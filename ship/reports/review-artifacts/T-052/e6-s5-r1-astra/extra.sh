set -eu
cd projects/yaarian/services/backend
export YAARIAN_TEST_DATABASE=yaarian_t052s5a_test YAARIAN_DB_TESTS=1
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s5-a/probe.config.mts --reporter=verbose overlap.test.ts > ../../../../data/t052-s5-a/overlap.log 2>&1 || echo 'check overlap.log'
S5_PLANT=fake23503 ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s5-a/own-fault.config.mts overlap.test.ts -t 'unrelated FK' > ../../../../data/t052-s5-a/m-fk-own.log 2>&1 || echo 'check m-fk-own.log'
