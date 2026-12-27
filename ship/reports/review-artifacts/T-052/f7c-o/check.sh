#!/usr/bin/env bash
# T-052 F7c delta review (O). Run from the worktree root: bash data/f7c-o/check.sh <plain FILES|probe FILES|lint|typecheck|clean>
set -uo pipefail
cd -- "$(dirname -- "$0")/../../projects/yaarian"
unset DATABASE_URL REDIS_URL
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_f7co_test
date '+start %H:%M:%S'
uptime
case "${1:-}" in
  # The repository's own configuration, so that the real time limits apply.
  plain) shift; timeout 280s node node_modules/vitest/vitest.mjs run --root services/backend --no-fsModuleCache --maxWorkers 1 --no-file-parallelism --reporter verbose "$@" ;;
  # My configuration: plants the fault named in FAULT in memory, no source file is changed.
  probe) shift; timeout 280s node node_modules/vitest/vitest.mjs run --config ../../data/f7c-o/vitest.config.mjs "$@" ;;
  typecheck) timeout 280s npm run typecheck ;;
  lint) timeout 280s npm run lint ;;
  clean) timeout 20s node --import tsx ../../data/f7c-o/drop-database.mjs ;;
esac
code=$?
date '+end %H:%M:%S'
echo "exit $code"
exit "$code"
