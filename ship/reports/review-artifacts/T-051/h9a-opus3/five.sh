#!/bin/bash
# F-T-051-891: the committed full-pipe test alone, six times. Under the lock.
for i in 1 2 3 4 5 6; do
  echo "run $i"
  bash /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/h9a-opus3/test.sh src/staff/waiting-process.test.ts -t "F-T-051-877: a full pipe" 2>&1 | grep -E "✓|×|Tests |exit=|waiting-process.test.ts:[0-9]"
done
