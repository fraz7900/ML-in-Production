#!/usr/bin/env bash
# Usage: run.sh <vitest arguments>. Own database only. One worker, so that two runs together stay at the allowed two.
set -euo pipefail
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/services/backend
export YAARIAN_TEST_DATABASE=yaarian_t052s3o_test
exec ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 "$@"
