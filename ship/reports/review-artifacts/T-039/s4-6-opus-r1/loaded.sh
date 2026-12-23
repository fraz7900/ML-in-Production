#!/bin/bash
# Review load run: two busy workers and the probe share the same two cores.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/s4-6-opus-r1 || exit 1
taskset -c 2,3 node burn.mjs 75 &
taskset -c 2,3 node burn.mjs 75 &
uptime
taskset -c 2,3 timeout 60 ../../projects/yaarian/node_modules/.bin/tsx timing.mts
for i in 1 2 3; do
  taskset -c 2,3 timeout 40 ../../projects/yaarian/node_modules/.bin/tsx --test ../../projects/yaarian/scripts/phone-test-delay.test.ts | grep -E "✖|is not within|^ℹ (pass|fail|duration)"
done
wait
