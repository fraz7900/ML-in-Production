#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus || exit 1
flock -w 7000 /tmp/yaarian-tests-a.lock python3 data/h3a-opus3/direct.py > data/h3a-opus3/out-direct.txt 2>&1
flock -w 7000 /tmp/yaarian-tests-a.lock python3 data/h3a-opus3/extra.py redis-probe@1.0 redis-probe@1.2 cleanup-late@0.8 > data/h3a-opus3/out-stops-6.txt 2>&1
