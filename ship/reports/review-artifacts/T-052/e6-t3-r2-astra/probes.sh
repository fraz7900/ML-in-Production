set -u
export YAARIAN_TEST_DATABASE=yaarian_t052t3r2a_test
export YAARIAN_DB_TESTS=1
unset DATABASE_URL REDIS_URL
cd projects/yaarian/services/backend
REVIEW=head ../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache --configLoader native --config ../../../../data/t052-t3r2-a/review.config.mjs src/rooms/erased-call.test.ts -t 'Astra' > ../../../../data/t052-t3r2-a/head.log 2>&1
REVIEW=base ../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache --configLoader native --config ../../../../data/t052-t3r2-a/review.config.mjs src/rooms/erased-call.test.ts -t 'Astra queue' > ../../../../data/t052-t3r2-a/base.log 2>&1
REVIEW=r1 ../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache --configLoader native --config ../../../../data/t052-t3r2-a/review.config.mjs src/rooms/erased-call.test.ts -t 'Astra queue' > ../../../../data/t052-t3r2-a/r1.log 2>&1
