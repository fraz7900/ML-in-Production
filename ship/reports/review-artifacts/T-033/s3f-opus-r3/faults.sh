#!/bin/bash
# Runs the author's new test file once per deliberate fault, one worker, a cache folder per fault.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus/projects/yaarian/apps/mobile || exit 1
for fault in coveredIgnored neverUnder notHidden noQueue noUnsentGuard noCallSpeech alwaysLive ignoreClosed; do
  echo "== $fault"
  MUT=$fault ../../node_modules/.bin/jest --runInBand --config ../../../../data/t033-s3f-opus-r3/jest.cjs t033-s3f-front 2>&1 | grep -E "^  ●|Tests:|does not fit" | sort -u
done
