set -eu
cd projects/yaarian/services/backend
node --input-type=module -e '
import { Client } from "pg"
const db = new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"})
await db.connect()
try {
  await db.query("DROP DATABASE IF EXISTS yaarian_t052s7a_guard_test")
  await db.query("DROP DATABASE IF EXISTS yaarian_t052s7a_test")
  const left=await db.query("SELECT datname FROM pg_database WHERE datname = ANY($1)", [["yaarian_t052s7a_guard_test","yaarian_t052s7a_test"]])
  console.log("assigned databases remaining",left.rowCount)
  if(left.rowCount) process.exitCode=1
} finally {await db.end()}
'
