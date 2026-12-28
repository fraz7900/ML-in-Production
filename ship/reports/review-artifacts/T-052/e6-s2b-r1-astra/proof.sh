set -uC
unset DATABASE_URL REDIS_URL FAULT PROBE
export YAARIAN_TEST_DATABASE=yaarian_t052s2ba_test YAARIAN_DB_TESTS=1
cd projects/yaarian/services/backend || exit 2
run_review_test() {
 ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --reporter=verbose --silent=false --disableConsoleIntercept --config ../../../../data/t052-s2b-a/proof.config.mjs "$@"
}
PROBE=boundary FAULT=baseline run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/proof-baseline-plus.log 2>&1
echo baseline-plus=$?
FAULT=answer run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/proof-answer.log 2>&1
echo answer=$?
FAULT=early run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/proof-early.log 2>&1
echo early=$?
FAULT=cancel run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/proof-cancel.log 2>&1
echo cancel=$?
FAULT=barred run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/proof-barred.log 2>&1
echo barred=$?
FAULT=cancelledStep run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/proof-cancelledStep.log 2>&1
echo cancelledStep=$?
FAULT=replayDrops run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/proof-replayDrops.log 2>&1
echo replayDrops=$?
PROBE=boundary FAULT=barred run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/proof-barred-plus.log 2>&1
echo barred-plus=$?
PROBE=boundary FAULT=cancelledStep run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/proof-cancelledStep-plus.log 2>&1
echo cancelledStep-plus=$?
PROBE=boundary FAULT=early run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/proof-early-plus.log 2>&1
echo early-plus=$?
