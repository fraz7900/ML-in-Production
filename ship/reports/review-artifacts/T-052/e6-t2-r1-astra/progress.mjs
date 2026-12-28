import pg from 'pg'
const url=new URL(process.env.DATABASE_URL??"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian")
if(url.hostname!=="127.0.0.1")throw Error("loopback required")
url.pathname="/yaarian_t052t2a_test"
const db=new pg.Client({connectionString:url.href,connectionTimeoutMillis:2500})
await db.connect()
try{
console.log((await db.query("select state,wait_event_type,wait_event,count(*),max(now()-query_start) from pg_stat_activity where datname=current_database() group by 1,2,3")).rows)
console.log((await db.query("select last_value from public.suite_lock_seq_block")).rows)
}finally{await db.end()}
