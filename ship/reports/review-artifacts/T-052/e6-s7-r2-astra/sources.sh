cd projects/yaarian
cat package.json
cd services/backend/src
cat consent/routes.ts | head -170
grep -nE 'confirm|app.put|setTimeout|reply|send\(' consent/v3.ts
cat safety/routes.ts | head -165
cd safety/erase
sed -n '1,118p;225,270p' s7-worlds.test.ts
grep -nE 'test\(|it\(' {line,ended,loop-all,f7-clock,profile-step}.test.ts
cat request-step.ts
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix1-build/pr-3-test.md
ls /home/fraz79/projects/paseo-trial-repo/data/*s7*brief*
