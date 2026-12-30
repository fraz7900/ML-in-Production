#!/bin/bash
# Under the lock: src/staff with 2 workers on two processors only (as a small CI machine), and beside it, on others, types and lint.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/h9a-opus3 || exit 9
taskset -c 0,1 bash test.sh src/staff > staff.log 2>&1 &
(
  cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian || exit 9
  taskset -c 4,5 npm run typecheck -w @yaarian/backend > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/h9a-opus3/typecheck.log 2>&1
  echo "typecheck backend exit=$?"
  taskset -c 4,5 node_modules/.bin/eslint services/backend/src/staff > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/h9a-opus3/lint.log 2>&1
  echo "lint src/staff exit=$?"
) &
wait
grep -E "^ +×|Tests |Test Files|Duration|vitest exit|hard limit|full pipe|only part of the line" staff.log
