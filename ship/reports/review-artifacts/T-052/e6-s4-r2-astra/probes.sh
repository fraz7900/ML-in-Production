set -uC
if ! grep -q 'Test Files' data/t052-s4-a2/checks.log; then
  ps -u fraz79 -o pid,etime,pcpu,stat,comm | grep vitest
  until grep -q 'Test Files' data/t052-s4-a2/checks.log; do sleep 3; done
fi
test "$(git rev-parse HEAD)" = f0db268b9b9f06368e852e904524d5854a15fdbb || exit 3
cd projects/yaarian/services/backend || exit 3
export YAARIAN_TEST_DATABASE=yaarian_t052s4a2_test YAARIAN_DB_TESTS=1
node -e 'if(process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).hostname !== "127.0.0.1")process.exit(1)' || exit 3
run_consent_review() {
  S4_CASE="$1" ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --config ../../../../data/t052-s4-a2/review.config.mjs src/safety/erase/consent-step.test.ts -t "$2" --reporter=verbose
}
run_consent_review control 'A2 |rolls back when|ignores an unrelated|accepts t|goes before or after|v3 write under way' > ../../../../data/t052-s4-a2/control.log 2>&1
echo "control $?"
run_consent_review skip-partial 'rolls back when' > ../../../../data/t052-s4-a2/partial.log 2>&1
echo "partial $?"
run_consent_review wrong-pair 'A2 empty cost' > ../../../../data/t052-s4-a2/pair.log 2>&1
echo "pair $?"
run_consent_review one-edge 'A2 chain requires' > ../../../../data/t052-s4-a2/edge.log 2>&1
echo "edge $?"
