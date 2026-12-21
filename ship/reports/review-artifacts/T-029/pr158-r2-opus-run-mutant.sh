#!/bin/bash
# run.sh <mutant> <testfile> [vitest args]; always restores routes.ts from the pristine copy
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-029-s3a-r2-opus
cd $W/projects/yaarian/services/backend || exit 2
m=$1; shift; f=$1; shift
node $W/data/r2mut/mutate.mjs src/calls/routes.ts $W/data/r2mut/routes.pristine.ts "$m" || exit 2
../../node_modules/.bin/vitest run "$f" "$@" 2>&1 | grep -E "^ +(✓|×)|Test Files|Tests |HookTimeout|AssertionError|Expected|Received" | head -40
cp $W/data/r2mut/routes.pristine.ts src/calls/routes.ts
git diff --stat src/calls/routes.ts
