const {Client} = require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/node_modules/pg")
async function inspect(){
  const c=new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres",connectionTimeoutMillis:3000})
  await c.connect()
  try{
    console.log((await c.query("SELECT current_database(),current_setting('server_version')")).rows)
    if(process.argv[2]==="finish"){
      await c.query("DROP DATABASE IF EXISTS yaarian_t052s7r4a_test")
      await c.query("DROP DATABASE IF EXISTS yaarian_t052s7r4a_guard_test")
    }
    const found=await c.query("SELECT datname FROM pg_database WHERE datname IN ('yaarian_t052s7r4a_test','yaarian_t052s7r4a_guard_test')")
    console.log('Assigned databases present',found.rows)
    if(process.argv[2]==="finish" && found.rowCount) process.exitCode=1
  } finally {await c.end()}
}
inspect().catch(e=>{console.error(e.message);process.exitCode=1})
