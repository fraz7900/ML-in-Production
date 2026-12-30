set -euo pipefail
cd projects/yaarian
node --input-type=module -e '
import {Client} from "pg"
const c=new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"})
await c.connect()
try {
 await c.query("DROP DATABASE IF EXISTS yaarian_t052swa_guard_test")
 await c.query("DROP DATABASE IF EXISTS yaarian_t052swa_test")
 const left=await c.query("SELECT datname FROM pg_database WHERE datname=ANY($1)",[["yaarian_t052swa_guard_test","yaarian_t052swa_test"]])
 if (left.rowCount) throw new Error("Astra database remains")
 console.log("Verified both Astra databases absent on port 5433")
} finally {await c.end()}'
git status --short
