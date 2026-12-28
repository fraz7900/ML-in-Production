set -eu
cd projects/yaarian/services/backend
export YAARIAN_TEST_DATABASE=yaarian_t052t2a_test YAARIAN_DB_TESTS=1
../../node_modules/.bin/vitest run src/calls/ src/rooms/ src/safety/ src/lock-sites t1- t2- --no-fsModuleCache --maxWorkers=2 > ../../../../data/t052-t2-a/checks.log 2>&1
