#!/usr/bin/env bash
set -euo pipefail
export NODE_OPTIONS="--import=$(pwd)/data/t052-s3/f048-31-rewrite.mjs"
bash data/t052-s3/checks.sh src/auth/account-lines.test.ts -t 'never tells a request of an old server' 2>&1 | tee data/t052-s3/f048-31-red.log
