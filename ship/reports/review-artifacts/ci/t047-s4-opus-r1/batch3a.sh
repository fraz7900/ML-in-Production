#!/bin/bash
# app.test: slow before "up", slow after "up", hang after "up".
go=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1/go.sh
APP_PRE=4000 bash $go head 'DEPLOY_ENV is missing' src/app.test.ts src/old-app.test.ts
APP_POST=4000 bash $go head 'F-T-016-6' src/app.test.ts src/old-app.test.ts
APP_POST=100000 bash $go head 'F-T-016-6' src/app.test.ts
