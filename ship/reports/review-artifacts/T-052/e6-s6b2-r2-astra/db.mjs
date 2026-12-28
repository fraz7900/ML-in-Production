import pg from "../../projects/yaarian/node_modules/pg/lib/index.js"
const c=new pg.Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"})
await c.connect()
try {
await c.query("DROP DATABASE IF EXISTS yaarian_t052sw2a_test")
await c.query("DROP DATABASE IF EXISTS yaarian_t052sw2a_guard_test")
if(process.argv[2]==="fresh"){
await c.query("CREATE DATABASE yaarian_t052sw2a_test")
await c.query("CREATE DATABASE yaarian_t052sw2a_guard_test")
}
console.log((await c.query("select datname from pg_database where datname in ('yaarian_t052sw2a_test','yaarian_t052sw2a_guard_test')")).rows)
}finally{await c.end()}
