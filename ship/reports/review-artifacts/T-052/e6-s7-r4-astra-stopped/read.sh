#!/bin/bash
cd /home/fraz79/projects/paseo-trial-repo
case "$1" in
rules)
cmp PROJECT.md /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/PROJECT.md || cat PROJECT.md
cat docs/project-map.md docs/review-protocol.md
grep -n '^## ' docs/lessons.md
;;
prior)
cat data/s7-fix3-brief.md
cd ship/reports/review-artifacts/T-052
ls -la e6-s7-r3-astra/
cat e6-s7-r3-astra/result.json e6-s7-r3-astra/matrix.md e6-s7-fix3-build/table.md
;;
faults)
cd ship/reports/review-artifacts/T-052
cat e6-s7-r3-astra/*mjs e6-s7-fix3-build/faults.config.mjs
;;
source)
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus
git diff 87863a844 f6ddaec04
git log -6 --oneline
find projects/yaarian/services/backend/src -name '*s7*'
;;
checklist)
sed -n '16,43p' docs/lessons.md
sed -n '163,166p' PROJECT.md
;;
details)
cd ship/reports/review-artifacts/T-052
sed -n '129,280p' e6-s7-r3-astra/result.json
wc -l e6-s7-r3-astra/*.mjs e6-s7-fix3-build/faults.config.mjs
cat e6-s7-fix3-build/faults.config.mjs
;;
original)
cd ship/reports/review-artifacts/T-052/e6-s7-r3-astra
cat review.config.mjs checks.config.mjs
diff -u checks.config.mjs last.config.mjs
;;
code)
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase
cat test-s7-model.ts test-s7-journal.ts test-s7-world.ts
;;
cases)
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase
cat s7-cases.test.ts s7-model.test.ts
rg 'line|Date' s7-worlds.test.ts
rg -n 'getTransactionStatus|readyForQuery|_pulseQueryQueue|_txStatus' ../../../../../node_modules/pg/lib/client.js
which psql
;;
target)
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend/src/safety/erase
nl -ba test-s7-model.ts | tail -88
head -62 test-s7-world.ts
cat test-s7-journal.ts
rg -n -C 3 'CREATE TABLE erase_line' ../../../migrations
sed -n '300,342p' ../../../../../node_modules/pg/lib/client.js
cat ../../test-db.ts | head -150
git diff --stat 6bfc64440 c6f7b337c
git diff --stat dcc258ad9 d1850bd4b
git diff --stat 89982d7cc 7b76b31d3
git diff --stat 93841f2a0 5a2a14b6f
;;
focused)
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend
cat src/safety/erase/s7-cases.test.ts
sed -n '370,398p;616,665p;750,797p' ../../node_modules/pg/lib/client.js
rg -n 'guard_test|_guard' src/test* 
rg -in 'deferrable' migrations
cat src/safety/erase/line.ts
git diff --stat 93841f2a0 5a2a14b6f
node --version
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r3-astra/drop.cjs
;;
more)
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus
head -100 projects/yaarian/services/backend/migrations/045_files.sql
rg -n 's7.moving|_guard_test' projects/yaarian/services/backend/src
find . -iname '*e6*design*'
rg -n 'S7|commit' tasks/T-052* | tail -32
rg -n '618' /home/fraz79/projects/paseo-trial-repo/ship/decisions.md | tail -3
sed -n '280,299p' /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r3-astra/result.json
;;
brief)
sed -n '7932,7955p' ship/decisions.md
ls data | grep -E 'e6|s7'
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus
git log -4 c6f7b337c --oneline
git diff --stat 87863a844 f6ddaec04
git status --short
;;
esac
