cp /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r1-opus/faults.config.mjs data/t052-s7r2-a/opus.mjs
cp /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r1-astra/fault.config.mjs data/t052-s7r2-a/astra.mjs
cd projects/yaarian/services/backend
grep -nE 's7|skip|DB' src/test-db.ts
cat src/safety/erase/queue.ts | grep 'queue.step'
grep -n -E 'opener|NULL' migrations/040*.sql
grep -n 'it.skipIf.*case 8' src/safety/erase/f7-story.test.ts
grep -n 'profile_set' src/safety/erase/*.ts | head -15
cat ../../eslint.config.* | head -65
