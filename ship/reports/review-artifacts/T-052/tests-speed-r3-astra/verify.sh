set -u
cd projects/yaarian/services/backend || exit 1
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose --silent=false --config ../../../../data/t052-sp-a/cleanup-probe.mjs --mode base2 src/staff/codes.test.ts -t 'returns unsure with no code' > ../../../../data/t052-sp-a/base4.log 2>&1
echo "base exit $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose --silent=false --config ../../../../data/t052-sp-a/cleanup-probe.mjs --mode head2 src/staff/codes.test.ts -t 'returns unsure with no code' > ../../../../data/t052-sp-a/head4.log 2>&1
echo "head exit $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --reporter=verbose --silent=false --config ../../../../data/t052-sp-a/cleanup-probe.mjs --mode repair src/staff/codes.test.ts -t 'returns unsure with no code' > ../../../../data/t052-sp-a/repaired4.log 2>&1
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sp-a/count.mjs --mode base3 src/staff/rest.test.ts -t 'last page of 800' > ../../../../data/t052-sp-a/base3.log 2>&1
echo "base exit $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sp-a/count.mjs --mode head3 src/staff/rest.test.ts -t 'last page of 800' > ../../../../data/t052-sp-a/head3.log 2>&1
echo "head exit $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sp-a/count.mjs --mode clean src/staff/rest.test.ts -t 'last page of 800' > ../../../../data/t052-sp-a/clean.log 2>&1
echo "base exit $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sp-a/count.mjs --mode fixed src/staff/rest.test.ts -t 'last page of 800' > ../../../../data/t052-sp-a/fixed.log 2>&1
echo "head exit $?"
