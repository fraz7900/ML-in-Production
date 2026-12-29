cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian || exit 1
case "$1" in
  check) node /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/database.cjs ;;
  build)
    flock -w 7000 /tmp/yaarian-tests-b.lock npm run build -w @yaarian/shared > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/build.log 2>&1 || exit 1
    flock -w 7000 /tmp/yaarian-tests-b.lock npm run typecheck > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/typecheck.log 2>&1 ;;
  tests)
    cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 1
    flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r4a_test /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/s7-model.test.ts src/safety/erase/s7-worlds.test.ts src/safety/erase/s7-cases.test.ts > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/baseline.log 2>&1 ;;
  finish)
    flock -w 7000 /tmp/yaarian-tests-b.lock node /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/database.cjs finish
    git status --short ;;
esac
