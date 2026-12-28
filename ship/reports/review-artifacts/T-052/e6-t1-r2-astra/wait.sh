set -eu
cd projects/yaarian/services/backend
unset DATABASE_URL REDIS_URL
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052t1r2a_test FORCE_COLOR=0
wait_case() {
  REVIEW="$1" ../../node_modules/.bin/vitest run --config ../../../../data/t052-t1r2-a/wait.mjs --reporter=verbose --silent=false --no-fsModuleCache --maxWorkers 1 src/t1-ended-pair.test.ts -t "$2"
}
wait_case create25 "call create waits" > ../../../../data/t052-t1r2-a/create25.log 2>&1
wait_case slow404 "call create waits" > ../../../../data/t052-t1r2-a/slow404.log 2>&1 || echo 'check red slow404'
wait_case v3early "v3 confirm answers 404|v3 confirm rechecks" > ../../../../data/t052-t1r2-a/v3early.log 2>&1 || echo 'check red v3early'
