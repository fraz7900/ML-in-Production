set -eu
cd projects/yaarian/services/backend
unset DATABASE_URL REDIS_URL
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052t1r2a_test FORCE_COLOR=0
run_case() {
  REVIEW="$1" ../../node_modules/.bin/vitest run --config ../../../../data/t052-t1r2-a/delta.mjs --reporter=verbose --silent=false --no-fsModuleCache --maxWorkers 1 src/t1-ended-pair.test.ts -t "$2"
}
T1_ACCEPT_REPEATS=25 run_case trace "call vanishes during" > ../../../../data/t052-t1r2-a/trace.log 2>&1
EXTRA=1 run_case prior "review create|review retained|review terminal" > ../../../../data/t052-t1r2-a/prior-create.log 2>&1
EXTRA=1 run_case head "review " > ../../../../data/t052-t1r2-a/probe-final.log 2>&1
run_case prior "final terminal|flags missing consent" > ../../../../data/t052-t1r2-a/prior.log 2>&1 || echo 'check red prior'
run_case terminal "final terminal" > ../../../../data/t052-t1r2-a/terminal.log 2>&1 || echo 'check red terminal'
run_case quiet "flags missing consent" > ../../../../data/t052-t1r2-a/quiet.log 2>&1 || echo 'check red quiet'
EXTRA=1 run_case wrong "review create removed" > ../../../../data/t052-t1r2-a/wrong.log 2>&1 || echo 'check red wrong'
EXTRA=1 run_case notice "review OFF absent notice v1" > ../../../../data/t052-t1r2-a/notice.log 2>&1 || echo 'check red notice'
run_case swallow "reconciliation skips" > ../../../../data/t052-t1r2-a/swallow.log 2>&1 || echo 'check red swallow'
T1_ACCEPT_REPEATS=25 run_case limits "." > ../../../../data/t052-t1r2-a/limits.log 2>&1 || echo 'check registration count'
