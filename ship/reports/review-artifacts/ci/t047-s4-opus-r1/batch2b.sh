#!/bin/bash
# join-removal (late look) and budget 47 (late outcome, late checkout).
go=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1/go.sh
JOIN_LATE=700 bash $go head 'uncertain listing' src/join-removal.test.ts src/old-join-removal.test.ts
JOIN_LATE=2000 bash $go head 'uncertain listing' src/join-removal.test.ts
JOIN_LATE=2000 bash $go f1 'uncertain listing' src/join-removal.test.ts
JOIN_LATE=2600 bash $go f1 'uncertain listing' src/join-removal.test.ts
OUT_LATE=200 bash $go head 'waits twice' src/budget.test.ts src/old-budget.test.ts
OUT_LATE=450 bash $go head 'waits twice' src/budget.test.ts
CHECKOUT_LATE=400 bash $go head 'waits twice' src/budget.test.ts
CHECKOUT_LATE=400 bash $go f1 'waits twice' src/budget.test.ts
