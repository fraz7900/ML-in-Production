#!/usr/bin/env bash
set -euo pipefail
cd projects/yaarian/services/backend
unset DATABASE_URL REDIS_URL YAARIAN_DB_TESTS
export DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_k3s_test
../../node_modules/.bin/vitest run --maxWorkers="${K3S_WORKERS:-1}" --no-fsModuleCache "$@"
