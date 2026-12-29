cd projects/yaarian/services/backend/src
cat consent/receipts.ts | head -85
grep -n -E 'app.get|return|handle|cardOf' profiles.ts
cat safety/erase/chat-step.ts | head -120
grep -n 'held\|declin' ../migrations/*sql | grep -E 'request|held' | tail -35
grep -n -E 'held|answered|used' friend-request-end.test.ts
grep -nE 'send\(|POST|GET' safety/erase/s7-worlds.test.ts | head -42
grep -n -E 'kind|guard_test' *guard*.ts
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix1-build/fix1/drop-db.cjs
