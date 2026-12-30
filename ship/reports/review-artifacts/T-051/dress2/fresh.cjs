const {Client}=require('../../projects/yaarian/node_modules/pg')
const {parseEnv}=require('node:util')
const {readFileSync}=require('node:fs')
const all=process.argv[2]==='all'
const db=all?'yaarian_dress2all_test':'yaarian_dress2_test'
const cfg=parseEnv(readFileSync(all?'data/dress2/all.env':'data/dress2/chats.env','utf8'))
const own=new Client({connectionString:cfg.DATABASE_URL})
const admin=new Client({host:'127.0.0.1',port:5433,database:'postgres',user:'yaarian',password:'yaarian_dev_only'})
async function fresh(){
 await own.connect()
 const row=(await own.query("select current_database() db,current_user u,datdba::regrole::text owner from pg_database where datname=current_database()")).rows[0]
 if(row.db!==db||row.u!=='yaarian_dress2_role'||row.owner!==row.u)throw Error('owner mismatch')
 await own.end()
 await admin.connect()
 if(all){
   await admin.query('DROP DATABASE yaarian_dress2all_test')
   await admin.query('CREATE DATABASE yaarian_dress2all_test OWNER yaarian_dress2_role')
 }else{
   await admin.query('DROP DATABASE yaarian_dress2_test')
   await admin.query('CREATE DATABASE yaarian_dress2_test OWNER yaarian_dress2_role')
 }
 await admin.end()
 console.log('fresh',db)
}
fresh().catch(e=>{console.error(e.code,e.message);process.exit(1)})
