set -euo pipefail
git rev-parse --verify HEAD
git diff --quiet a00d42e5c227d94ccaa06ea268b1359111c9a48f
cd projects/yaarian
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052swa_test
node --input-type=module -e 'import {Client} from "pg";const c=new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"}); await c.connect();await c.end()'
exec 9>>/tmp/yaarian-tests-b.lock
flock -w 7000 9
date -u
npm run build -w @yaarian/shared
cd services/backend
status=0
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase src/lock-sites src/files-switch.test.ts src/files-off.test.ts src/auth/small-clean src/email-confirmed-at.test.ts || status=1
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config ../../../../data/t052-sw-a/vitest.config.mjs || status=1
date -u
exit "$status"
