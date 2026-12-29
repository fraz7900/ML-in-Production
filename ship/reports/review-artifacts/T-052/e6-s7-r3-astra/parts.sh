#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 2
echo '===part rules'
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/rules
sed -n '16,43p' /home/fraz79/projects/paseo-trial-repo/docs/lessons.md
echo '===part design'
head -192 /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-design.md
echo '===part delta'
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/delta
echo '===part oldA'
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/{result.json,matrix.md}
echo '===part oldO'
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus/result.json
echo '===part faultA'
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/{extra.mjs,follow.config.mjs,delay.config.mjs,overlap.config.mjs,astra.mjs,fault-list.mjs,review.config.mjs,checks.mjs}
echo '===part faultO'
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus/{faults.config.mjs,gaps.test.ts,r1-opus.mjs}
echo '===part builder'
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix2-build/{table.md,faults.config.mjs,watch.test.ts,hour.config.mjs}
echo '===part files'
ls /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/drop.cjs
grep -nE '672|28 day|28 \*|hour 48|hour 384' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase/*.test.ts
echo '===part pg'
cat ../../node_modules/pg/lib/client.js
echo '===part prod'
for file in /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase/*.ts; do case "$file" in *test*) continue;; esac; echo "$file"; cat "$file"; done
echo '===part test-s7-model'
cat -n /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase/test-s7-model.ts
echo '===part test-s7-world'
cat -n /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase/test-s7-world.ts
echo '===part test-s7-journal'
cat -n /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase/test-s7-journal.ts
echo '===part s7-model.test'
cat -n /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase/s7-model.test.ts
echo '===part s7-worlds.test'
cat -n /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase/s7-worlds.test.ts
echo '===part s7-cases.test'
cat -n /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase/s7-cases.test.ts
