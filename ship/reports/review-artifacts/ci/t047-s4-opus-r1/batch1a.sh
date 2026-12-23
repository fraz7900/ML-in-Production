#!/bin/bash
# Lane A: app, budget, pr139-r3. No delay: clean copy, then the old faults.
go=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1/go.sh
bash $go head 'DEPLOY_ENV is missing|H-146|F-T-029-502|three consent writers' src/app.test.ts src/old-app.test.ts src/budget.test.ts src/old-budget.test.ts src/pr139-r3-repro.test.ts src/old-pr139-r3-repro.test.ts
bash $go f1 'DEPLOY_ENV is missing|waits twice' src/app.test.ts src/old-app.test.ts src/budget.test.ts src/old-budget.test.ts
bash $go f2 'waits twice' src/budget.test.ts src/old-budget.test.ts
bash $go f3 'waits twice' src/budget.test.ts src/old-budget.test.ts
bash $go f4 'F-T-029-502|three consent writers' src/budget.test.ts src/old-budget.test.ts src/pr139-r3-repro.test.ts src/old-pr139-r3-repro.test.ts
