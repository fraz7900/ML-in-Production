#!/bin/bash
# One stop at a time, nothing beside it.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus || exit 1
for ms in 100 140 180 220 260 300; do python3 data/h3a-opus2/F-T-051-907.py 1 $ms | head -1; done
