#!/usr/bin/env bash
# Runs the new test file of S5h once per planted fault, one worker, without the module cache.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian || exit 1
for fault in storedBeforeCommit roomLater notRecorded wrongCode notAllowed everyTime appliedLate endedReason; do
  echo "=== $fault"
  S5H_FAULT=$fault timeout 150 node_modules/.bin/vitest run --config ../../data/t041-s5h-opus-r1/vitest.config.mjs \
    --fsModuleCache=false src/t041-s5h-block-answer.test.ts 2>&1 | grep -E "Tests |Test Files|FAIL|does not match|never loaded" | sort -u | cut -c1-190
done
