set -u
export YAARIAN_TEST_DATABASE=yaarian_t052s2ar2a_test
export YAARIAN_DB_TESTS=1
runReviewCase() {
  ../../node_modules/.bin/vitest run --config ../../../../data/t052-s2ar2-a/vitest.config.mjs --maxWorkers=1 --no-fsModuleCache src/safety/erase/report-call-facts.test.ts "$@"
  echo "status $?"
}
runReviewCase > ../../../../data/t052-s2ar2-a/control.log 2>&1
FAULT=roundTime runReviewCase > ../../../../data/t052-s2ar2-a/roundTime.log 2>&1
FAULT=skipClosed runReviewCase > ../../../../data/t052-s2ar2-a/skipClosed.log 2>&1
FAULT=orphan runReviewCase > ../../../../data/t052-s2ar2-a/orphan.log 2>&1
FAULT=alwaysYes runReviewCase > ../../../../data/t052-s2ar2-a/alwaysYes.log 2>&1
FAULT=received runReviewCase > ../../../../data/t052-s2ar2-a/received.log 2>&1
OLD=1 runReviewCase -t 'stores all four' > ../../../../data/t052-s2ar2-a/oldControl.log 2>&1
OLD=1 FAULT=received runReviewCase -t 'stores all four' > ../../../../data/t052-s2ar2-a/oldReceived.log 2>&1
