#!/bin/bash
# consent-era 159 (one budget): late look, late answer of the look, late outcome; with and without the per-wait fault.
go=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1/go.sh
LATE_LOOK=1500 bash $go f2 'ONE budget' src/consent-era.test.ts
LATE_REPLY=1200 bash $go f2 'ONE budget' src/consent-era.test.ts
LATE_REPLY=1200 bash $go head 'ONE budget' src/consent-era.test.ts
LATE_REPLY=800 bash $go f2 'ONE budget' src/consent-era.test.ts
LATE_LOOK=3200 bash $go head 'ONE budget' src/consent-era.test.ts
OUT_LATE=500 bash $go head 'ONE budget' src/consent-era.test.ts src/old-consent-era.test.ts
READ_LATE=400 bash $go head 'fails the startup with a fixed code|ONE budget|equal era' src/consent-era.test.ts src/old-consent-era.test.ts
