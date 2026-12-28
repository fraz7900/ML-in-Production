set -u
export YAARIAN_TEST_DATABASE=yaarian_t052t3r2a_test
export YAARIAN_DB_TESTS=1
unset DATABASE_URL REDIS_URL
cd projects/yaarian/services/backend
REVIEW=parties ../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache --configLoader native --config ../../../../data/t052-t3r2-a/review.config.mjs src/rooms/erased-call.test.ts -t 'reclassifies' > ../../../../data/t052-t3r2-a/parties.log 2>&1
REVIEW=reclass ../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache --configLoader native --config ../../../../data/t052-t3r2-a/review.config.mjs src/rooms/erased-call.test.ts -t 'Astra lock wait' > ../../../../data/t052-t3r2-a/reclass.log 2>&1
REVIEW=limit ../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache --configLoader native --config ../../../../data/t052-t3r2-a/review.config.mjs src/rooms/erased-call.test.ts -t 'decides joins before' > ../../../../data/t052-t3r2-a/limit.log 2>&1
REVIEW=skip ../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache --configLoader native --config ../../../../data/t052-t3r2-a/review.config.mjs src/rooms/erased-call.test.ts -t 'after a join alone' > ../../../../data/t052-t3r2-a/skip.log 2>&1
REVIEW=replay ../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache --configLoader native --config ../../../../data/t052-t3r2-a/review.config.mjs src/rooms/erased-call.test.ts -t 'Astra replay' > ../../../../data/t052-t3r2-a/replay.log 2>&1
REVIEW=clock ../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache --configLoader native --config ../../../../data/t052-t3r2-a/review.config.mjs src/pr105-astra-schedules.test.ts src/join-schedule.test.ts -t '1305|ignored' > ../../../../data/t052-t3r2-a/clock.log 2>&1
grep -E 'LOADED|AssertionError|Tests ' ../../../../data/t052-t3r2-a/parties.log ../../../../data/t052-t3r2-a/reclass.log ../../../../data/t052-t3r2-a/limit.log ../../../../data/t052-t3r2-a/skip.log ../../../../data/t052-t3r2-a/replay.log ../../../../data/t052-t3r2-a/clock.log
