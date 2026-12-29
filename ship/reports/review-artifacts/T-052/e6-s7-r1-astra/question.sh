set -eu
cd projects/yaarian/services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7a_test
run_review_tests() {
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src "$@"
}
export S7_FAULT=split
export S7_SETTINGS=yes
run_review_tests --config ../../../../data/t052-s7-a/question.config.mjs src/safety/erase/s7-model.test.ts -t 'seed 1 '
export S7_SETTINGS=no
export S7_QUESTION=yes
run_review_tests --config ../../../../data/t052-s7-a/question.config.mjs src/safety/erase/s7-model.test.ts -t 'says late'
export S7_FAULT=hash
run_review_tests --config ../../../../data/t052-s7-a/fault.config.mjs src/safety/erase/s7-model.test.ts -t 'seed 1 '
