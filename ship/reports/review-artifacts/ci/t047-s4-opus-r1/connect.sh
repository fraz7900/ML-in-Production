#!/bin/bash
# The recommendation on the connect limit: test-db.ts with 5 s in a copy, behind a proxy that is 3 s late.
base=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1
src=$base/head/services/backend/src
sed 's/connectionTimeoutMillis: 2500/connectionTimeoutMillis: 5000/' "$src/test-db.ts" > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1/head/services/backend/src/d-test-db.ts
grep -c 'connectionTimeoutMillis: 5000' "$src/d-test-db.ts"
bash $base/go.sh head 'late|silent' src/d-connect.test.ts
bash $base/files.sh 0 src/old-app.test.ts src/old-budget.test.ts
