set -eu
cd projects/yaarian/services/backend
export YAARIAN_TEST_DATABASE=yaarian_t052s5a_test YAARIAN_DB_TESTS=1
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s5-a/probe.config.mts --reporter=verbose waits.test.ts -t 'opposite report order' > ../../../../data/t052-s5-a/cycle.log 2>&1 || echo 'Check cycle.log'
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --exclude '**/zz-s4b-head-privacy.test.ts' --exclude '**/src/data/**' src/safety/ src/calls src/rooms src/staff/ src/report src/lock-sites src/t1- src/t2- > ../../../../data/t052-s5-a/checks.log 2>&1
