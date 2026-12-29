cd projects/yaarian/services/backend/src
grep -n -A20 'function viewer' auth/routes.ts
grep -n -E 'arrival|Budget|deadline|pool' consent/v3.ts | head -48
grep -n -E 'CREATE TABLE consents|REFERENCES friendships' ../migrations/001_core.sql -A9
sed -n '337,401p' safety/erase/f7-story.test.ts
cd ../../../../../data/t052-s7r2-a
tail -n 10 seeds.log
grep -E 'f7-slow|mismatch' marks.log
date -u
