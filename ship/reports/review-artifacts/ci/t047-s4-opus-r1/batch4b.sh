#!/bin/bash
# pr139-r3 1141: the old test with a late first look, and the new one with an answer too late for the second wait.
go=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1/go.sh
t='three consent writers'
LATE_LOOK=1800 bash $go f4 "$t" src/old-pr139-r3-repro.test.ts
LATE_LOOK=1800 bash $go head "$t" src/old-pr139-r3-repro.test.ts
LATE_REPLY=2700 bash $go f4 "$t" src/pr139-r3-repro.test.ts
LATE_REPLY=2700 bash $go head "$t" src/pr139-r3-repro.test.ts
