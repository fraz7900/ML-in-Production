cd projects/yaarian/services/backend/src/safety/erase
nl -ba test-s7-world.ts | sed -n '81,175p;187,380p'
sed -n '30,71p;94,112p;228,307p' test-s7-model.ts
cat ended.ts
grep -A22 observedUseRankSql ../../auth/replace.ts
cat ../../auth/small-clean.ts
cat ../../../../package.json
