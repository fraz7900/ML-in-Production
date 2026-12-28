set -eu
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052t1a_test FORCE_COLOR=0
check_trial() {
  CHECK="$1" ../../node_modules/.bin/vitest run --config ../../../../data/t052-t1-a/verify.mjs --no-fsModuleCache --maxWorkers 1 --reporter=default "$2" -t "$3"
}
if check_trial head src/auth/suspended.test.ts 'calls/routes.ts#2' > ../../../../data/t052-t1-a/auth-head.log 2>&1; then echo unexpected-green; fi
check_trial head src/t1-ended-pair.test.ts 'accept answers 404' > ../../../../data/t052-t1-a/held.log 2>&1
if check_trial bad src/t1-ended-pair.test.ts 'accept answers 404' > ../../../../data/t052-t1-a/held-bad.log 2>&1; then echo unexpected-green; fi
check_trial candidate src/t1-ended-pair.test.ts 'accept answers 404|review final terminal|preserves accept|call create' > ../../../../data/t052-t1-a/candidate.log 2>&1
rg 'LOADED|Tests  |AssertionError|delivery finished|WAIT |AFTER DELETE' ../../../../data/t052-t1-a/{auth-head,held,held-bad,candidate}.log
