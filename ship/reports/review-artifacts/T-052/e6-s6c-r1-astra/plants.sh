set -uC
cd projects/yaarian/services/backend || exit 1
env FAULT=budget flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/consent-step.test.ts -t 'gives the whole' > ../../../../data/t052-s6c-a/plants-budget.log 2>&1
echo budget $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-budget.log; then exit 2; fi
env FAULT=order flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/consent-step.test.ts -t 'holds no pair' > ../../../../data/t052-s6c-a/plants-order.log 2>&1
echo order $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-order.log; then exit 2; fi
env FAULT=late flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/profile-step.test.ts -t 'starts at 672' > ../../../../data/t052-s6c-a/plants-late.log 2>&1
echo late $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-late.log; then exit 2; fi
env FAULT=map flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/profile-step.test.ts -t 'leaves each column' > ../../../../data/t052-s6c-a/plants-map.log 2>&1
echo map $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-map.log; then exit 2; fi
env FAULT=scan flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/lock-sites.erase-key.test.ts > ../../../../data/t052-s6c-a/plants-scan.log 2>&1
echo scan $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-scan.log; then exit 2; fi
env FAULT=small flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/call-step.test.ts -t 'takes one call' > ../../../../data/t052-s6c-a/plants-small.log 2>&1
echo small $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-small.log; then exit 2; fi
env FAULT=room flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/call-step.test.ts -t 'takes nothing when' > ../../../../data/t052-s6c-a/plants-room.log 2>&1
echo room $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-room.log; then exit 2; fi
env FAULT=count flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/call-step.test.ts -t 'takes nothing when' > ../../../../data/t052-s6c-a/plants-count.log 2>&1
echo count $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-count.log; then exit 2; fi
env FAULT=deadline flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/call-step.test.ts -t 'gives an attempt' > ../../../../data/t052-s6c-a/plants-deadline.log 2>&1
echo deadline $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-deadline.log; then exit 2; fi
env FAULT=q flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/staff/asked-erased.test.ts -t 'just before the rows' > ../../../../data/t052-s6c-a/plants-q.log 2>&1
echo q $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-q.log; then exit 2; fi
env FAULT=view flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/staff/asked-erased.test.ts -t 'just before the row of' > ../../../../data/t052-s6c-a/plants-view.log 2>&1
echo view $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-view.log; then exit 2; fi
env FAULT=susp flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/staff/asked-erased.test.ts -t 'deleted while suspended' > ../../../../data/t052-s6c-a/plants-susp.log 2>&1
echo susp $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-susp.log; then exit 2; fi
env FAULT=successor flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/staff/asked-erased.test.ts -t 'interests,' > ../../../../data/t052-s6c-a/plants-successor.log 2>&1
echo successor $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-successor.log; then exit 2; fi
env FAULT=retry flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/staff/asked-erased.test.ts -t 'deleted while suspended' > ../../../../data/t052-s6c-a/plants-retry.log 2>&1
echo retry $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-retry.log; then exit 2; fi
env FAULT=lost flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/staff/asked-erased.test.ts -t 'deleted while suspended' > ../../../../data/t052-s6c-a/plants-lost.log 2>&1
echo lost $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-lost.log; then exit 2; fi
env FAULT=ring flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/t2-old-calls.test.ts -t 'action door answers 404 when the ringing' > ../../../../data/t052-s6c-a/plants-ring.log 2>&1
echo ring $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-ring.log; then exit 2; fi
env FAULT=mix flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ca_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-s6c-a/vitest.config.mjs src/safety/erase/call-step.test.ts > ../../../../data/t052-s6c-a/plants-mix.log 2>&1
echo mix $?
if grep -q 'dcg blocked' ../../../../data/t052-s6c-a/plants-mix.log; then exit 2; fi
