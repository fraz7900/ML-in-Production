set -eu
cd projects/yaarian/services/backend
unset DATABASE_URL REDIS_URL
export YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s4a_test
S4_MODE=review ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s4-a/review.config.mjs src/safety/erase/consent-step.test.ts -t 'Astra' > ../../../../data/t052-s4-a/review.log 2>&1
