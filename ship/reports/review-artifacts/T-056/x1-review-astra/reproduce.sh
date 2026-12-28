# Run from the reviewed worktree root with the assigned loopback database available.
cd projects/yaarian/services/backend && export TMPDIR="$PWD/../../../../data/t056x1-a" YAARIAN_TEST_DATABASE=yaarian_t056x1a_test YAARIAN_DB_TESTS=1 && unset DATABASE_URL REDIS_URL YAARIAN_WEBHOOK_STACK || exit 1

CASE=late ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --reporter=verbose --config ../../../../data/t056x1-a/review.config.mjs src/app-body-limit.test.ts || exit 1
for CASE in base late head
do
 export CASE MATRIX=1
 echo "$CASE"
 ../../node_modules/.bin/vitest run -t 'X1 matrix' --reporter=verbose --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t056x1-a/review.config.mjs src/app-body-limit.test.ts
 echo "exit $?"
done
