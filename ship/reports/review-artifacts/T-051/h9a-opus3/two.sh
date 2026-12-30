#!/bin/bash
# The two parts that mostly wait, side by side. Under the lock.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/h9a-opus3 || exit 9
bash host.sh database > database.log 2>&1 &
bash host.sh words > words.log 2>&1 &
wait
