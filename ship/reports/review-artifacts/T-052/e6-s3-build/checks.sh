#!/usr/bin/env bash
set -euo pipefail
cd projects/yaarian/services/backend
export YAARIAN_TEST_DATABASE=yaarian_t052s3_test
if (( $# == 0 )); then
  mapfile -t request_tests < <(rg -l 'friend_requests' src --glob '*.test.ts')
  set -- src/friend src/safety src/auth src/staff src/discovery src/lock-sites src/t1- "${request_tests[@]}"
fi
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 "$@"
