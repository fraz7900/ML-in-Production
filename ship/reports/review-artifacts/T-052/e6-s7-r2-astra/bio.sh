cd projects/yaarian
grep -R -n 'StoredBio' packages/shared/src | head
grep -n -E 'cardOf|profile' services/backend/src/profiles.ts | head -15
grep -R -n -E 'guard_test' services/backend/src/test*.ts services/backend/src/*guard*.ts | head
cd ../../data/t052-s7r2-a
date -u; tail -n 5 worlds.log
