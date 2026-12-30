const {Client} = require("../../projects/yaarian/node_modules/pg")
async function main(){
  const db = new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"})
  await db.connect()
  try{
    await db.query("DROP DATABASE IF EXISTS yaarian_t053rta_test")
    const result = await db.query("SELECT datname FROM pg_database WHERE datname='yaarian_t053rta_test'")
    console.log("Remaining Astra databases",result.rows)
    if(result.rowCount!==0)process.exitCode=1
  }finally{await db.end()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
