set -eu
export YAARIAN_TEST_DATABASE=yaarian_t052t3r2a_test
export YAARIAN_DB_TESTS=1
unset DATABASE_URL REDIS_URL YAARIAN_WEBHOOK_STACK
cd projects/yaarian/services/backend
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/rooms/ src/room- src/rooms- src/join- src/calls src/webhook- src/sweep src/lock-sites src/occupancy src/stale-room src/pr105 src/pr111 src/call-refs-migration --exclude src/webhook-stack.test.ts -t '^(?!.*real LiveKit)' > ../../../../data/t052-t3r2-a/check.log 2>&1
