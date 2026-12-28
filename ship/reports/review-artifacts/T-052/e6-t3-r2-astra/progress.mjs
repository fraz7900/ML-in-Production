import {createRequire} from 'node:module'
const {Client} = createRequire(new URL('../../projects/yaarian/services/backend/package.json',import.meta.url))('pg')
const db=new Client({host:'127.0.0.1',port:5432,user:'yaarian',password:'yaarian_dev_only',database:'yaarian_t052t3r2a_test',connectionTimeoutMillis:5000})
await db.connect()
try{
console.log((await db.query("SELECT state,wait_event,count(*),max(round(extract(epoch from now()-state_change))) AS seconds FROM pg_stat_activity WHERE datname=current_database() GROUP BY state,wait_event")).rows)
console.log((await db.query("SELECT last_value FROM public.suite_lock_seq_block")).rows)
}finally{await db.end()}
