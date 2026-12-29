set -eu
git status --short
test -z "$(git status --short)"
git switch --detach c81e1dad3c8651953a1650fff163722338a6f5f9
git rev-parse HEAD
git log --format=full b3201be1..c81e1dad3c8651953a1650fff163722338a6f5f9
git log --format=full 6397e1f3..fc9b9c7d445d7008181e3271a36ba603330179a2
git diff b3201be1 c81e1dad3c8651953a1650fff163722338a6f5f9
git diff 6397e1f3 fc9b9c7d445d7008181e3271a36ba603330179a2 -- projects/yaarian/services/backend/{README.md,src/safety/erase/{app-wiring,f6b}.test.ts}
