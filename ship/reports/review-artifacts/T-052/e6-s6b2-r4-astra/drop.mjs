import pg from "../../projects/yaarian/node_modules/pg/lib/index.js"
const client=new pg.Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"})
await client.connect()
try{
 await client.query("DROP DATABASE IF EXISTS yaarian_t052s6r4a_test")
 await client.query("DROP DATABASE IF EXISTS yaarian_t052s6r4a_guard_test")
 const left=await client.query("SELECT datname FROM pg_database WHERE datname IN ('yaarian_t052s6r4a_test','yaarian_t052s6r4a_guard_test')")
 console.log("Remaining assigned databases",left.rows)
 if(left.rowCount)process.exitCode=1
}finally{await client.end()}
