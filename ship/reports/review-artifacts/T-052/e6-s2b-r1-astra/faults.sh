set -uC
unset DATABASE_URL REDIS_URL FAULT PROBE
export YAARIAN_TEST_DATABASE=yaarian_t052s2ba_test YAARIAN_DB_TESTS=1
cd projects/yaarian/services/backend || exit 2
run_review_test() {
 ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s2b-a/review.config.mjs "$@"
}
PROBE=usage FAULT=baseline run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/baseline.log 2>&1
echo baseline=$?
FAULT=clock run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/clock.log 2>&1
echo clock=$?
FAULT=line run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/line.log 2>&1
echo line=$?
FAULT=later run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/later.log 2>&1
echo later=$?
FAULT=reset run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/reset.log 2>&1
echo reset=$?
FAULT=replay run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/replay.log 2>&1
echo replay=$?
FAULT=lower run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/lower.log 2>&1
echo lower=$?
FAULT=key run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/key.log 2>&1
echo key=$?
FAULT=check run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/check.log 2>&1
echo check=$?
FAULT=column run_review_test src/safety/erase/map.test.ts -t "names exactly the migrated columns" > ../../../../data/t052-s2b-a/column.log 2>&1
echo column=$?
FAULT=early run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/early.log 2>&1
echo early=$?
FAULT=answer run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/answer.log 2>&1
echo answer=$?
FAULT=cancel run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/cancel.log 2>&1
echo cancel=$?
PROBE=usage FAULT=early run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/early-plus.log 2>&1
echo early-plus=$?
PROBE=usage FAULT=answer run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/answer-plus.log 2>&1
echo answer-plus=$?
PROBE=usage FAULT=cancel run_review_test src/safety/erase/profile-step.test.ts > ../../../../data/t052-s2b-a/cancel-plus.log 2>&1
echo cancel-plus=$?
