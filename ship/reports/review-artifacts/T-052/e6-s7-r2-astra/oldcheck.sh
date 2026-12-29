cd projects/yaarian/services/backend/src
grep -nE 'go-on|rewind' safety/erase/*test.ts | grep -v s7 | head -45
grep -n 'spam_or_scam' safety/erase/*test.ts | grep -v s7 | head -26
grep -R -n -E 'profile_set|suspend' safety/erase/profile-step.test.ts
grep -n 'it(' auth/small-clean.test.ts
grep -n 'held' safety/erase/test-*.ts | head -20
cd ../../../../data/t052-s7r2-a
grep -E '× \|old-8|✓ \|old-(8|11|13).*\/(ended|loop-all|line)\.test' old.log | head -52
date -u
