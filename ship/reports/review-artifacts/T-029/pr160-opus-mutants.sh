#!/bin/bash
# usage: run.sh <mutant> <test files...>  (mutates only the scratch copy under data/mut)
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-029-s4-review-opus; Y=$W/projects/yaarian/services/backend; M=$W/data/mut/services/backend
name=$1; shift
for f in rooms/routes.ts rooms/mint-snapshot.ts rooms/join-check.ts; do cp $Y/src/$f $M/src/$f; done
python3 -I $W/data/mut-runner/mutate.py $M $name || exit 2
cd $M && timeout 580 npx vitest run "$@" 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "^ FAIL | × |Test Files|Tests " | sort -u | head -25
for f in rooms/routes.ts rooms/mint-snapshot.ts rooms/join-check.ts; do cp $Y/src/$f $M/src/$f; done
