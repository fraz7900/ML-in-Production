#!/bin/bash
# Really one at a time, finer moments of the network's making.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus || exit 1
for ms in 60 75 90 110 120 130 150 160 170; do python3 data/h3a-opus2/F-T-051-907.py 1 $ms | head -1; done
