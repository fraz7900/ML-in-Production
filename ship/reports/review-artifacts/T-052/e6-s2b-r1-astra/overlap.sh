set -uC
unset DATABASE_URL REDIS_URL FAULT PROBE
export YAARIAN_TEST_DATABASE=yaarian_t052s2ba_test YAARIAN_DB_TESTS=1
cd projects/yaarian/services/backend || exit 2
run_review_test() {
 ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --reporter=verbose --silent=false --disableConsoleIntercept --config ../../../../data/t052-s2b-a/review.config.mjs "$@"
}
PROBE=overlap run_review_test src/safety/erase/profile-step.test.ts -t Astra > ../../../../data/t052-s2b-a/overlap.log 2>&1
