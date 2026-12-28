set -uC
unset DATABASE_URL REDIS_URL FAULT PROBE
export YAARIAN_TEST_DATABASE=yaarian_t052s2ba_test YAARIAN_DB_TESTS=1
cd projects/yaarian/services/backend || exit 2
run_review_test() {
 ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --reporter=verbose --silent=false --disableConsoleIntercept --config ../../../../data/t052-s2b-a/review.config.mjs "$@"
}
PROBE=routes-filtered run_review_test src/safety/erase/profile-step.test.ts -t Astra > ../../../../data/t052-s2b-a/routes-filtered-verbose.log 2>&1
echo routes-filtered=$?
PROBE=migration run_review_test src/safety/erase/profile-step.test.ts -t Astra > ../../../../data/t052-s2b-a/migration-verbose.log 2>&1
echo migration=$?
PROBE=matrix run_review_test src/safety/erase/profile-step.test.ts -t Astra > ../../../../data/t052-s2b-a/matrix-verbose.log 2>&1
echo matrix=$?
PROBE=races run_review_test src/safety/erase/profile-step.test.ts -t Astra > ../../../../data/t052-s2b-a/races-verbose.log 2>&1
echo races=$?
