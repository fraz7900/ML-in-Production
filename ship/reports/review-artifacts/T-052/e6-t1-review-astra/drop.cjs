const {createRequire}=require('node:module')
const {Client}=createRequire(process.cwd()+'/package.json')('pg')
const {readFileSync}=require('node:fs')
const local=readFileSync('src/config.ts','utf8').match(/database.default\("(postgresql:[^"]+)"\)/)
if(!local)throw Error('missing local default')
const url=new URL(local[1])
if(url.hostname!=='127.0.0.1'||url.port!=='5432')throw Error('not loopback')
url.pathname='/postgres'
const db=new Client({connectionString:url.href})
async function dropAssigned(){
  await db.connect()
  try{
    await db.query('DROP DATABASE yaarian_t052t1a_test')
    const rows=await db.query("SELECT 1 FROM pg_database WHERE datname='yaarian_t052t1a_test'")
    console.log('databases matching yaarian_t052t1a_test',rows.rowCount)
  }finally{await db.end()}
}
dropAssigned()
