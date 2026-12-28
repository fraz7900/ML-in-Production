#!/usr/bin/env bash
set -euo pipefail
bash data/t052-s3/checks.sh src/auth/account-lines.test.ts -t 'never tells a request of an old server' 2>&1 | tee data/t052-s3/f048-31-green.log
if bash data/t052-s3/f048-31-red.sh; then
  echo 'Expected the in-memory table rewrite to break the regression test'
  exit 1
fi
rg -F 'The old-server account read returned zero rows' data/t052-s3/f048-31-red.log
rg -F 'AssertionError: expected 503 to be 204' data/t052-s3/f048-31-red.log
