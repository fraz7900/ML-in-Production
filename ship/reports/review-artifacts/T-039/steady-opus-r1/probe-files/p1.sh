#!/bin/bash
python3 -I "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/data/t039-steady-opus-r1/probe-files/uncollected.py" "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/data/t039-steady-opus-r1/probe-files/p1-4063412.pid" >/dev/null 2>&1 &
trap 'exit 0' INT
wait
