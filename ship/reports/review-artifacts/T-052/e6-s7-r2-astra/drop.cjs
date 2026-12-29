const { Client }=require("../../projects/yaarian/node_modules/pg")
async function dropAssigned(){
 const db=new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian"})
 await db.connect()
 try {
   await db.query("DROP DATABASE IF EXISTS yaarian_t052s7r2a_test")
   await db.query("DROP DATABASE IF EXISTS yaarian_t052s7r2a_guard_test")
   const left=await db.query("SELECT datname FROM pg_database WHERE datname IN ('yaarian_t052s7r2a_test','yaarian_t052s7r2a_guard_test')")
   console.log("Assigned databases remaining",left.rowCount)
   if(left.rowCount)process.exitCode=1
 }finally{await db.end()}
}
dropAssigned().catch(e=>{console.error(e.message);process.exitCode=1})
