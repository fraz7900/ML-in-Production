#!/bin/bash
# F-T-051-907: the old script first (is the race there today?), then the reviewed head. Three side by side.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus || exit 1
uptime
echo "##### old script, b46835277"
for ms in 100 140 180; do REVIEW_APP=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus3/old/projects/yaarian flock -w 7000 /tmp/yaarian-tests-a.lock python3 data/h3a-opus3/F-T-051-907.py 3 $ms 40; done
echo "##### head, 7ff40494"
for ms in 60 100 120 140 160 180 220 300; do flock -w 7000 /tmp/yaarian-tests-a.lock python3 data/h3a-opus3/F-T-051-907.py 3 $ms 40; echo "exit $?"; done
