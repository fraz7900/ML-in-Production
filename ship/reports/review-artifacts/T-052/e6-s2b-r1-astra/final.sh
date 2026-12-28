set -uC
unset DATABASE_URL REDIS_URL FAULT PROBE
export YAARIAN_TEST_DATABASE=yaarian_t052s2ba_test YAARIAN_DB_TESTS=1
cd projects/yaarian/services/backend || exit 2
run_review_test() {
 ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --reporter=verbose --silent=false --disableConsoleIntercept --config ../../../../data/t052-s2b-a/proof.config.mjs "$@"
}
PROBE=final-probes FAULT=baseline run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/final-baseline.log 2>&1
echo baseline=$?
PROBE=final-probes FAULT=barred run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/final-barred.log 2>&1
echo barred=$?
PROBE=final-probes FAULT=early run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/final-early.log 2>&1
echo early=$?
PROBE=final-probes FAULT=answer run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/final-answer.log 2>&1
echo answer=$?
PROBE=final-probes FAULT=cancelledStep run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/final-cancelledStep.log 2>&1
echo cancelledStep=$?
