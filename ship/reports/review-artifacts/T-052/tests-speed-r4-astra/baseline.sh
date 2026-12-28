set -u
cd projects/yaarian/services/backend || exit 1
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052sqa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/staff/rest.test.ts src/staff/codes.test.ts > ../../../../data/t052-sq-a/both.log 2>&1
echo "both $?"
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052sqa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/staff > ../../../../data/t052-sq-a/staff.log 2>&1
echo "staff $?"
