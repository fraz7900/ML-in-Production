const {Client}=require('../../projects/yaarian/node_modules/pg')
const {writeFileSync,readFileSync}=require('node:fs')
const secret=()=>require('crypto').randomBytes(32).toString('hex')
const admin = new Client({host:'127.0.0.1',port:5433,database:'postgres',user:'yaarian',password:'yaarian_dev_only',connectionTimeoutMillis:4000})
async function run(){
 const action=process.argv[2]
 await admin.connect()
 if(action==='setup'){
   const taken=await admin.query("select exists(select from pg_database where datname in ('yaarian_dress2_test','yaarian_dress2all_test')) or exists(select from pg_roles where rolname='yaarian_dress2_role') taken")
   if(taken.rows[0].taken)throw Error('name in use')
   const pw=secret()
   const sample=readFileSync('projects/yaarian/services/backend/README.md','utf8').split('### For the first outside test')[1].split('~~~'.replaceAll('~',String.fromCharCode(96))+'env\n')[1].split('\n\n')[0].split(String.fromCharCode(96))[0]
   const env=sample.replace('<user>:<password>@127.0.0.1:5432/<database>','yaarian_dress2_role:'+pw+'@127.0.0.1:5433/yaarian_dress2_test').replace('6379','6379/9').replace('<any word>',secret()).replaceAll('<random, 32 characters or more>',secret)+'PORT=29541\nLIVEKIT_WEBHOOK_PORT=29542\n'
   if(env.includes('<')||!env.startsWith('DEPLOY_ENV=staging'))throw Error('env')
   writeFileSync('data/dress2/chats.env',env,{mode:0o600,flag:'wx'})
   writeFileSync('data/dress2/all.env',env.replace('dress2_test','dress2all_test').replace('ERASING=chats','ERASING=all')+'FILES=off\n',{mode:0o600,flag:'wx'})
   await admin.query("CREATE ROLE yaarian_dress2_role LOGIN PASSWORD '"+pw+"'")
   await admin.query('CREATE DATABASE yaarian_dress2_test OWNER yaarian_dress2_role')
   await admin.query('CREATE DATABASE yaarian_dress2all_test OWNER yaarian_dress2_role')
 } else if(action==='drop'){
   const check=await admin.query("select count(*) as n from pg_database where datname in ('yaarian_dress2_test','yaarian_dress2all_test') and datdba='yaarian_dress2_role'::regrole")
   if(check.rows[0].n!=='2')throw Error('owner mismatch')
   for(const file of ['data/dress2/chats.env','data/dress2/all.env']){
     const client=new Client({connectionString:require('util').parseEnv(readFileSync(file,'utf8')).DATABASE_URL})
     await client.connect()
     await client.end()
   }
   await admin.query('DROP DATABASE yaarian_dress2_test')
   await admin.query('DROP DATABASE yaarian_dress2all_test')
   await admin.query('DROP ROLE yaarian_dress2_role')
 } else throw Error('setup or drop')
 console.log(action,'OK')
}
run().catch(e=>{console.error(e.code,e.message);process.exitCode=1}).finally(()=>admin.end())
