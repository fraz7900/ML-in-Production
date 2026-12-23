#!/bin/bash
# Lane B: consent-era, join-removal. No delay: clean copy, then the old faults.
go=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1/go.sh
bash $go head 'fails the startup with a fixed code|ONE budget|equal era|uncertain listing' src/consent-era.test.ts src/old-consent-era.test.ts src/join-removal.test.ts src/old-join-removal.test.ts
bash $go f1 'fails the startup with a fixed code' src/consent-era.test.ts src/old-consent-era.test.ts
bash $go f1 'uncertain listing' src/join-removal.test.ts
JOIN_LEFT=650 bash $go f1 'uncertain listing' src/old-join-removal.test.ts
bash $go f2 'ONE budget' src/consent-era.test.ts src/old-consent-era.test.ts
bash $go f3 'equal era' src/consent-era.test.ts src/old-consent-era.test.ts
