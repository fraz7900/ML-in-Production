#!/usr/bin/env bash
# Usage: bash forced.sh head|base. Clock still with both id orders, back 500 ms, back 5 s.
R=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t053-oc-o/run.sh
bash "$R" "$1-clean" none
bash "$R" "$1-still-low" 0 low
bash "$R" "$1-still-high" 0 high
bash "$R" "$1-back-500ms" 500 low
bash "$R" "$1-back-5s" 5000 low
