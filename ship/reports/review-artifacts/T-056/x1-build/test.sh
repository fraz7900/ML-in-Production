#!/usr/bin/env bash
set -euo pipefail
cd projects/yaarian/services/backend
export DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_t056x1_test
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian
export REDIS_URL=redis://127.0.0.1:6379
if [[ ${1:-} == focused ]]; then
  exec ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/app-body-limit.test.ts
fi
mapfile -t related < <(rg -l -g '*.test.ts' 'bodyLimit|\b413\b|REQUEST_TIMEOUT_MS' src)
exec ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 \
  src/app*.test.ts src/webhook*.test.ts src/lock-sites*.test.ts "${related[@]}"
