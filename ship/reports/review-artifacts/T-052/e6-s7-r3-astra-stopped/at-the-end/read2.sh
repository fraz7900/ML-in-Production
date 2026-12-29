#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus
git diff --stat 30e92209deaf946618467f1f2de5459d41da76e3 6bfc64440aa3ea25d57c889e697ddb063c62e0f1
git diff --stat 6bfc64440aa3ea25d57c889e697ddb063c62e0f1 dcc258ad92ab610e90deb6b6eeeaa0f202105b2d
git diff --stat dcc258ad92ab610e90deb6b6eeeaa0f202105b2d 89982d7cc1e809a87c2059061a40fb07c6d9171c
git diff --stat 89982d7cc1e809a87c2059061a40fb07c6d9171c 93841f2a0cb1f68fb0ae5f0f4e33cbe94301a029
git diff --stat 93841f2a0cb1f68fb0ae5f0f4e33cbe94301a029 87863a8449e4d0b6095a4a6455e3e1e8fcc6475a
echo ====design
awk '/^## 7\./{exit} {print}' /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-design.md
echo ==== /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/result.json
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/result.json
echo ==== /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/matrix.md
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/matrix.md
echo ==== /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/*.mjs
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/*.mjs
echo ==== /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus/result.json
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus/result.json
echo ==== /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus/matrix.md
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus/matrix.md
echo ==== /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus/*.mjs
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus/*.mjs
echo ==== /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus/*.test.ts
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus/*.test.ts
echo ==== /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix2-build/table.md
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix2-build/table.md
echo ==== /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix2-build/faults.config.mjs
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix2-build/faults.config.mjs
echo ==== /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix2-build/hour.config.mjs
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix2-build/hour.config.mjs
echo ==== /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix2-build/watch.test.ts
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix2-build/watch.test.ts
echo ====diff
git diff d9279da8f 87863a844
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend
ls -l /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/src/safety/erase
echo ====source
for file in /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/src/safety/erase/*s7*.ts
do
echo ==== "$file"
cat -n "$file"
done
echo ====product
for file in /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/src/safety/erase/*.ts
do
case "$file" in
*test*) continue ;;
esac
echo ==== "$file"
cat -n "$file"
done
echo ====times
grep -nEi 'hour|672|28 days|384|48 hours' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/src/safety/erase/*.test.ts
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/node_modules/pg/lib/client.js
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/package.json
command -v psql
node -v
