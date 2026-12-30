#!/usr/bin/env bash
# Base text of the three files. Two cases at a time, one worker each (the brief's two workers in total). Run behind the lock.
O=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t053-oc-o/one.sh
bash "$O" base-back-500ms 500 low & bash "$O" base-still-high 0 high & wait
bash "$O" base-still-low 0 low src/bio-opener.test.ts src/staff/truth.test.ts & bash "$O" base-clean none low & wait
