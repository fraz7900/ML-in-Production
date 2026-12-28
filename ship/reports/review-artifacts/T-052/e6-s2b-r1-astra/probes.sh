set -uC
unset DATABASE_URL REDIS_URL FAULT PROBE
export YAARIAN_TEST_DATABASE=yaarian_t052s2ba_test YAARIAN_DB_TESTS=1
cd projects/yaarian/services/backend || exit 2
run_review_test() {
 ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s2b-a/review.config.mjs "$@"
}
PROBE=migration run_review_test src/safety/erase/profile-step.test.ts -t Astra > ../../../../data/t052-s2b-a/migration.log 2>&1
echo migration=$?
PROBE=matrix run_review_test src/safety/erase/profile-step.test.ts -t Astra > ../../../../data/t052-s2b-a/matrix.log 2>&1
echo matrix=$?
PROBE=races run_review_test src/safety/erase/profile-step.test.ts -t Astra > ../../../../data/t052-s2b-a/races.log 2>&1
echo races=$?
PROBE=routes run_review_test src/safety/erase/profile-step.test.ts -t Astra > ../../../../data/t052-s2b-a/routes.log 2>&1
echo routes=$?
