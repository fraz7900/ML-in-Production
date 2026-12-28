set -eu
cd projects/yaarian/services/backend
unset DATABASE_URL REDIS_URL
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052t1r2a_test FORCE_COLOR=0
test_one_worker() {
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 1 "$@"
}
test_one_worker src/auth/suspended.test.ts src/consent src/calls src/lock-sites > ../../../../data/t052-t1r2-a/scoped.log 2>&1 &
scope=$!
REVIEW=base T1_ACCEPT_REPEATS=30 test_one_worker --config ../../../../data/t052-t1r2-a/delta.mjs src/t1-ended-pair.test.ts -t "call vanishes during" > ../../../../data/t052-t1r2-a/base.log 2>&1 || echo "check all 30 failed with 409"
T1_ACCEPT_REPEATS=30 test_one_worker src/t1-ended-pair.test.ts src/notice-schema.test.ts > ../../../../data/t052-t1r2-a/head.log 2>&1 || echo "check rate limits"
T1_ACCEPT_REPEATS=30 test_one_worker src/t1-ended-pair.test.ts -t "call vanishes during" > ../../../../data/t052-t1r2-a/repeat.log 2>&1
test_one_worker src/t1-ended-pair.test.ts > ../../../../data/t052-t1r2-a/normal.log 2>&1
wait "$scope"
