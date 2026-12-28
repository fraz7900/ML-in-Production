set -eu
cd data/t052-t2-a
export YAARIAN_TEST_DATABASE=yaarian_t052t2a_test YAARIAN_DB_TESTS=1
node_modules/.bin/vitest run review.test.ts --no-fsModuleCache --maxWorkers=1 --reporter=verbose > review.log 2>&1
