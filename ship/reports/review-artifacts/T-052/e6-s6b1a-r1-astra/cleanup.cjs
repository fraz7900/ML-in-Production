const {Pool}=require('../../projects/yaarian/node_modules/pg')
const assert=require('node:assert/strict')
const url=new URL(process.env.DATABASE_URL)
assert.equal(url.host,'127.0.0.1:5433')
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_t052s6ba_test')
url.pathname='/postgres'
const admin=new Pool({connectionString:url.href,connectionTimeoutMillis:2500})
async function clean(){
 try{
  await admin.query('DROP DATABASE IF EXISTS yaarian_t052s6ba_guard_test')
  await admin.query('DROP DATABASE IF EXISTS yaarian_t052s6ba_test')
  const result=await admin.query("SELECT datname FROM pg_database WHERE datname IN ('yaarian_t052s6ba_guard_test','yaarian_t052s6ba_test')")
  assert.equal(result.rowCount,0)
  console.log('Both assigned database names absent')
 }finally{await admin.end()}
}
clean().catch(e=>{console.error(e);process.exitCode=1})
