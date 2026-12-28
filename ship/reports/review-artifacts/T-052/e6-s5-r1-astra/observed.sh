set -eu
cd projects/yaarian/services/backend
export YAARIAN_TEST_DATABASE=yaarian_t052s5a_test YAARIAN_DB_TESTS=1
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s5-a/probe.config.mts --reporter=verbose observed.test.ts > ../../../../data/t052-s5-a/observed.log 2>&1
S5_PLANT=order ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s5-a/own-fault.config.mts observed.test.ts -t 'parents come last' > ../../../../data/t052-s5-a/m-order-own.log 2>&1 || echo 'check order'
S5_PLANT=participantDue ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s5-a/own-fault.config.mts observed.test.ts -t 'no participant visited' > ../../../../data/t052-s5-a/m-participantDue-own.log 2>&1 || echo 'check participant'

