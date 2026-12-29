cd projects/yaarian/services/backend
grep -in -A8 'Used\b' README.md | grep -A8 -Ei 'answered|reached|^.*\*\*used'
cat tsconfig.json package.json
cd src/safety/erase
cat use-mark.ts s7-verdicts.json
nl -ba test-s7-world.ts
nl -ba s7-model.test.ts
