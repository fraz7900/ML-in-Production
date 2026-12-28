set -eu
cd projects/yaarian/services/backend
unset DATABASE_URL REDIS_URL
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052t1r2a_test FORCE_COLOR=0
pending_case() {
  EXTRA=1 REVIEW="$1" ../../node_modules/.bin/vitest run --config ../../../../data/t052-t1r2-a/pending.mjs --reporter=verbose --silent=false --no-fsModuleCache --maxWorkers 1 src/t1-ended-pair.test.ts -t "review retained double|review forced pending|review create"
}
pending_case base > ../../../../data/t052-t1r2-a/verified-base.log 2>&1
pending_case head > ../../../../data/t052-t1r2-a/verified-head.log 2>&1
grep -E 'PENDING|READY|RETAINED|Tests  ' ../../../../data/t052-t1r2-a/verified-base.log ../../../../data/t052-t1r2-a/verified-head.log
