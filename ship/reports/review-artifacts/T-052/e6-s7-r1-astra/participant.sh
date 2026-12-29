set -u
cd projects/yaarian/services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7a_test
run_review_tests() {
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src "$@"
}
export S7_FAULT=room
run_review_tests --config ../../../../data/t052-s7-a/participant.config.mjs src/safety/erase/s7-model.test.ts src/safety/erase/call-step.test.ts -t 'seed 1 |waits for live calls and every outstanding room row'
