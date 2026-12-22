#!/bin/bash
# usage: mut.sh <mutant> <test files...>  -- mutates only the scratch copy under data/d224/mut, restores it after
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-029-s4-d224-opus
Y=$W/projects/yaarian/services/backend; M=$W/data/d224/mut/yaarian/services/backend
FILES="src/rooms/routes.ts src/rooms/mint-precheck.ts src/rooms/mint-snapshot.ts src/rooms/join-check.ts src/db.ts"
name=$1; shift
for f in $FILES; do cp $Y/$f $M/$f; done
echo "### $name"
python3 -I $W/data/d224/bin/mutate.py $M "$name" || exit 2
(cd $M && git diff --no-index --stat $Y/src $M/src | tail -2)
bash /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-029/pr160-r2-opus-run.sh $M "$@"
for f in $FILES; do cp $Y/$f $M/$f; done
