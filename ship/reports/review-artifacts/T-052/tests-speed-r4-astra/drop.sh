set -eu
cd projects/yaarian/services/backend
flock -w 1500 /tmp/yaarian-tests-a.lock env NODE_ENV=test DEPLOY_ENV=test node --input-type=module -e '
import pg from "pg";
const client = new pg.Client({ connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" })
await client.connect()
try {
  const check = async () => (await client.query("SELECT datname FROM pg_database WHERE datname = ANY($1)",[["yaarian_t052sqa_test","yaarian_t052sqa_guard_test"]])).rows
  console.log("before",await check())
  await client.query("DROP DATABASE IF EXISTS yaarian_t052sqa_test")
  await client.query("DROP DATABASE IF EXISTS yaarian_t052sqa_guard_test")
  console.log("after",await check())
} finally { await client.end() }
' > ../../../../data/t052-sq-a/drop.log 2>&1
