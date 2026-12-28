set -euC
test "$(git rev-parse HEAD)" = f0db268b9b9f06368e852e904524d5854a15fdbb
cd projects/yaarian/services/backend
export YAARIAN_TEST_DATABASE=yaarian_t052s4a2_test YAARIAN_DB_TESTS=1
node -e 'if(process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).hostname !== "127.0.0.1")process.exit(1)'
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety/erase src/lock-sites*.test.ts > ../../../../data/t052-s4-a2/checks.log 2>&1
