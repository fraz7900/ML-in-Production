node --check data/t052-s7r2-a/extra.mjs
cd projects/yaarian/services/backend
grep -nE 'erase_line|sign_in_hash' migrations/04*.sql | head -30
grep -n -E 'category|evidence' migrations/*sql | head -16
grep -n 'SELECT id FROM accounts\|account}.closed_at' src/safety/erase/ended.ts
grep -n 'WHEN a.status' src/auth/replace.ts
cat src/safety/erase/line.ts | head -70
cat src/safety/erase/main.ts | grep -C8 'goOnLine.pool'
