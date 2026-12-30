#!/bin/bash
# Two and three stops side by side.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus || exit 1
uptime
for ms in 100 150 200 280; do python3 data/h3a-opus2/F-T-051-907.py 2 $ms; done
for ms in 100 180; do python3 data/h3a-opus2/F-T-051-907.py 3 $ms 40; done
