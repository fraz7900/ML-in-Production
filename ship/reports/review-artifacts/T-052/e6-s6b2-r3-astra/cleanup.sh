set -eu
flock -w 7000 /tmp/yaarian-tests-b.lock node data/t052-s6r3-a/cleanup.mjs
git rev-parse HEAD
git diff --stat 6397e1f3c43fa8886bd5aeda40cc26613b398029 fc9b9c7d445d7008181e3271a36ba603330179a2
git diff c81e1dad3c8651953a1650fff163722338a6f5f9 fc9b9c7d445d7008181e3271a36ba603330179a2 -- projects/yaarian/services/backend/src/safety/erase/{loop,queue,all-queues,report,report.test,chat-step,consent-step,call-step}.ts
git status --short
test -z "$(git status --short)"
