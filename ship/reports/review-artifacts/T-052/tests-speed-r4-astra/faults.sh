set -u
cd projects/yaarian/services/backend || exit 1
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052sqa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sq-a/probes.mjs --mode clean src/staff/rest.test.ts src/staff/codes.test.ts -t 'last page of 800|gathered list|returns unsure with no code' > ../../../../data/t052-sq-a/clean.log 2>&1
echo "clean $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052sqa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sq-a/probes.mjs --mode cte src/staff/rest.test.ts -t 'last page of 800' > ../../../../data/t052-sq-a/cte.log 2>&1
echo "cte $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052sqa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sq-a/probes.mjs --mode early src/staff/rest.test.ts -t 'last page of 800' > ../../../../data/t052-sq-a/early.log 2>&1
echo "early $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052sqa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sq-a/probes.mjs --mode join src/staff/rest.test.ts -t 'last page of 800' > ../../../../data/t052-sq-a/join.log 2>&1
echo "join $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052sqa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sq-a/probes.mjs --mode oldcounter src/staff/rest.test.ts -t 'gathered list' > ../../../../data/t052-sq-a/oldcounter.log 2>&1
echo "oldcounter $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052sqa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sq-a/probes.mjs --mode oldrelease src/staff/codes.test.ts -t 'returns unsure with no code' > ../../../../data/t052-sq-a/oldrelease.log 2>&1
echo "oldrelease $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052sqa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sq-a/probes.mjs --mode busy src/staff/codes.test.ts -t 'returns unsure with no code' > ../../../../data/t052-sq-a/busy.log 2>&1
echo "busy $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052sqa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sq-a/probes.mjs --mode leak src/staff/codes.test.ts -t 'returns unsure with no code' > ../../../../data/t052-sq-a/leak.log 2>&1
echo "leak $?"
