#!/bin/bash
# pr139-r3 1141, new test, late first look or answer: fault in place, then correct code.
go=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1/go.sh
t='three consent writers'
LATE_LOOK=1800 bash $go f4 "$t" src/pr139-r3-repro.test.ts
LATE_REPLY=1800 bash $go f4 "$t" src/pr139-r3-repro.test.ts
LATE_REPLY=1800 bash $go head "$t" src/pr139-r3-repro.test.ts
LATE_LOOK=0,2000 bash $go head "$t" src/pr139-r3-repro.test.ts
