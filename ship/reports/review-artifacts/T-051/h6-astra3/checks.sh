#!/bin/bash
set -u
cd projects/yaarian || exit 1
flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install tsx scripts/server-command.test.ts
echo "table exit $?"
cd services/backend || exit 1
flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install vitest run src/migration-back.test.ts
echo "migration exit $?"
cd ../.. || exit 1
flock -w 7000 /tmp/yaarian-tests-b.lock npm run typecheck
echo "typecheck exit $?"
flock -w 7000 /tmp/yaarian-tests-b.lock npm run lint
echo "lint exit $?"
