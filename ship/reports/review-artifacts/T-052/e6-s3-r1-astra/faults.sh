cd projects/yaarian/services/backend || exit 1
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s3a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s3-a/equality.config.mjs src/friend-request-end.test.ts > ../../../../data/t052-s3-a/equality.log 2>&1
echo equality $?
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s3a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s3-a/missing.config.mjs src/friend-request-end.test.ts > ../../../../data/t052-s3-a/missing.log 2>&1
echo missing $?
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s3a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s3-a/lockargs.config.mjs src/friend-request-end.test.ts > ../../../../data/t052-s3-a/lockargs.log 2>&1
echo lockargs $?
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s3a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s3-a/skipclock.config.mjs src/friend-request-end.test.ts > ../../../../data/t052-s3-a/skipclock.log 2>&1
echo skipclock $?
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s3a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s3-a/skipraise.config.mjs src/friend-request-end.test.ts > ../../../../data/t052-s3-a/skipraise.log 2>&1
echo skipraise $?
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s3a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s3-a/swapped.config.mjs src/safety/erase/map.test.ts -t 'checks the friend request erasure index' > ../../../../data/t052-s3-a/swapped.log 2>&1
echo swapped $?
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s3a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s3-a/unique.config.mjs src/safety/erase/map.test.ts -t 'checks the friend request erasure index' > ../../../../data/t052-s3-a/unique.log 2>&1
echo unique $?
