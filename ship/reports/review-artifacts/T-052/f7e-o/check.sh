#!/usr/bin/env bash
# T-052 F7e delta review (O). From the worktree root: bash data/f7e-o/check.sh <test ARGS|build|typecheck|lint|zone|clean>
set -uo pipefail
cd -- "$(dirname -- "$0")/../../projects/yaarian"
unset DATABASE_URL REDIS_URL
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_f7eo_test
date '+start %H:%M:%S'
case "${1:-}" in
  test) shift; timeout 200s node node_modules/vitest/vitest.mjs run --root services/backend --no-fsModuleCache --maxWorkers 1 --no-file-parallelism --reporter verbose "$@" ;;
  build) timeout 100s npm run build:shared ;;
  typecheck) timeout 280s npm run typecheck --workspaces --if-present ;;
  lint) timeout 280s npm run lint ;;
  zone) timeout 20s node --import tsx ../../data/f7e-o/database.mjs zone ;;
  clean) timeout 20s node --import tsx ../../data/f7e-o/database.mjs drop ;;
esac
code=$?
date '+end %H:%M:%S'
echo "exit $code"
exit "$code"
