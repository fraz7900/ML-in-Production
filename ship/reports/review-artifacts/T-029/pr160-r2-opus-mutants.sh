#!/bin/bash
# usage: mut.sh <mutant> <test files...>  -- mutates only the scratch copy under data/mut, restores it after
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-029-s4-r2-opus
Y=$W/projects/yaarian/services/backend; M=$W/data/mut/yaarian/services/backend
FILES="src/rooms/routes.ts src/rooms/mint-precheck.ts src/rooms/mint-snapshot.ts src/rooms/join-check.ts src/db.ts"
name=$1; shift
for f in $FILES; do cp $Y/$f $M/$f; done
echo "### $name"
python3 -I $W/data/r2/mutate.py $M "$name" || exit 2
bash $W/data/r2/run.sh $M "$@"
for f in $FILES; do cp $Y/$f $M/$f; done
