#!/bin/bash
# heads.sh: typecheck at each of the four lower heads, then back to the top head. Run behind the lock.
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus
S=$W/data/t052-s7r2-o
cd $W/projects/yaarian
for H in 0fbaadda55986f7ffafed059742d2fb3b4064bc9 0e13d8ee4a3d5d794fb856388f426d85b1343df4 1213978d15319d744b4c55dfb2d2233692ca78df 511b043060264f9963b88902b8fa76ecfbfa825c; do
  git switch --detach -q $H || break
  npm run typecheck > $S/typecheck-low.log 2>&1
  T=$?
  echo "$(git rev-parse --short HEAD) typecheck exit $T errors $(grep -c 'error TS' $S/typecheck-low.log)"
done
git switch --detach -q d9279da8fa50a9095dad4c6a2c1f0435376695c2
echo "back at $(git rev-parse --short HEAD)"
git status --short
