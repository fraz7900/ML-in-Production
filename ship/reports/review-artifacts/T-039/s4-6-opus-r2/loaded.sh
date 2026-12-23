#!/bin/bash
# Review load run (Opus R2): on cores 2 and 3 only, two busy workers, the tests (3 times) and the plain-delay probe, all at once.
R=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus
TSX=$R/projects/yaarian/node_modules/.bin/tsx
cd "$R" || exit 1
taskset -c 2,3 node data/s4-6-opus-r2/burn.mjs 50 &
taskset -c 2,3 node data/s4-6-opus-r2/burn.mjs 50 &
taskset -c 2,3 timeout 55 "$TSX" data/s4-6-opus-r2/plain.mts &
for _ in 1 2 3; do
  taskset -c 2,3 timeout 40 "$TSX" --test projects/yaarian/scripts/phone-test-delay.test.ts | grep -E "✖|is not within|^ℹ (pass|fail|duration)"
done
wait
