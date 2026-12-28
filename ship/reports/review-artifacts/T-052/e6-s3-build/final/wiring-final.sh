#!/usr/bin/env bash
set -euo pipefail
export NODE_OPTIONS="--import=$(pwd)/data/t052-s3/wiring-test-db.mjs"
bash data/t052-s3/checks.sh src/safety/erase/app-wiring.test.ts 2>&1 | tee data/t052-s3/wiring-final.log
