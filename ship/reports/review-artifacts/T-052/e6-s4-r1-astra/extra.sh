set -eu
cd projects/yaarian/services/backend
unset DATABASE_URL REDIS_URL
export YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s4a_test
S4_MODE=barredAgain ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s4-a/review.config.mjs src/safety/erase/consent-step.test.ts -t 'is due only' > ../../../../data/t052-s4-a/barredAgain.log 2>&1 || echo "barredAgain exit $?"
S4_MODE=earlyCommit ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s4-a/review.config.mjs src/safety/erase/consent-step.test.ts -t 'changes nothing of the last group' > ../../../../data/t052-s4-a/earlyCommit.log 2>&1 || echo "earlyCommit exit $?"
