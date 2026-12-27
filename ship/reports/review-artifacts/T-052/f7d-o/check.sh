#!/usr/bin/env bash
# T-052 F7d delta review (O). From the worktree root: bash data/f7d-o/check.sh <test ARGS|build|typecheck|lint|clean>
set -uo pipefail
cd -- "$(dirname -- "$0")/../../projects/yaarian"
unset DATABASE_URL REDIS_URL
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_f7do_test
date '+start %H:%M:%S'
uptime
case "${1:-}" in
  test) shift; timeout 200s node node_modules/vitest/vitest.mjs run --root services/backend --no-fsModuleCache --maxWorkers 1 --no-file-parallelism --reporter verbose "$@" ;;
  probe) timeout 60s node node_modules/vitest/vitest.mjs run --config ../../data/f7d-o/vitest.config.mjs ;;
  build)timeout 100s npm run build:shared ;;
  # `build` has run at this head already; not again here, so that a test running beside this never reads a half-written dist.
  typecheck) timeout 280s npm run typecheck --workspaces --if-present ;;
  lint) timeout 280s npm run lint ;;
  clean) timeout 20s node --import tsx ../../data/f7d-o/drop-database.mjs ;;
esac
code=$?
date '+end %H:%M:%S'
echo "exit $code"
exit "$code"
