#!/usr/bin/env bash
# Usage: probe.sh <script> [arguments]
set -euo pipefail
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-s3-o
export YAARIAN_TEST_DATABASE=yaarian_t052s3o_test
exec timeout 170 ../../projects/yaarian/node_modules/.bin/tsx --tsconfig ../../projects/yaarian/services/backend/tsconfig.json "$@"
