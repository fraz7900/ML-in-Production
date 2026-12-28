#!/usr/bin/env bash
set -euo pipefail
bash data/t052-s3/checks.sh src/friend-request-end.test.ts 2>&1 | tee data/t052-s3/request-final.log
bash data/t052-s3/recheck.sh typecheck
bash data/t052-s3/recheck.sh lint
