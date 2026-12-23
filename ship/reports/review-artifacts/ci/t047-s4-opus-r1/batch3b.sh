#!/bin/bash
# app.test: a child that never says "up"; then the trial fix of lockWait for consent-era 159.
go=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1/go.sh
APP_PRE=100000 bash $go head 'F-T-016-6' src/app.test.ts
python3 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1/fix.py
LATE_REPLY=1200 bash $go f2 'ONE budget' src/d-fix-era.test.ts
LATE_REPLY=1200 bash $go head 'ONE budget' src/d-fix-era.test.ts
