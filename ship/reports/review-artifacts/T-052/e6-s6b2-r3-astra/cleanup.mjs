import pg from "../../projects/yaarian/node_modules/pg/lib/index.js"
const db=new pg.Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"})
await db.connect()
try {
 await db.query("DROP DATABASE IF EXISTS yaarian_t052s6r3a_test")
 await db.query("DROP DATABASE IF EXISTS yaarian_t052s6r3a_guard_test")
 const r=await db.query("SELECT datname FROM pg_database WHERE datname IN ('yaarian_t052s6r3a_test','yaarian_t052s6r3a_guard_test')")
 console.log("remaining databases",r.rows)
 if(r.rowCount)process.exitCode=1
}finally{await db.end()}
