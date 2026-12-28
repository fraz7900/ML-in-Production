set -u
cd projects/yaarian/services/backend || exit 1
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sp-a/cleanup-probe.mjs --mode base2 src/staff/codes.test.ts -t 'returns unsure with no code' > ../../../../data/t052-sp-a/base2.log 2>&1
echo "base exit $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sp-a/cleanup-probe.mjs --mode head2 src/staff/codes.test.ts -t 'returns unsure with no code' > ../../../../data/t052-sp-a/head2.log 2>&1
echo "head exit $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sp-a/cleanup-probe.mjs --mode repair src/staff/codes.test.ts -t 'returns unsure with no code' > ../../../../data/t052-sp-a/repair.log 2>&1
