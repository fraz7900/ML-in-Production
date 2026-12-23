// From services/backend run node --import tsx <path>. Normal pools. Six slots occupied, no timers needed.
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
process.env.DEPLOY_ENV='test'
const {isolatedDatabase}=await import(process.cwd()+'/src/test-db.ts')
const {readConfig}=await import(process.cwd()+'/src/config.ts')
const {buildApp}=await import(process.cwd()+'/src/app.ts')
const db=await isolatedDatabase()
const tag='astra_'+randomUUID()
const url=new URL(db.config.DATABASE_URL)
url.searchParams.set('application_name',tag)
const config=readConfig({...process.env,DATABASE_URL:url.href,DB_VIEWER_SLOTS:'1',DB_PRE_AUTH_POOL_SIZE:'2',DB_FOREGROUND_POOL_SIZE:'6'})
const app=buildApp({config,redisPrefix:db.redisPrefix})
const post=async handle=>(await app.inject({method:'POST',url:'/v1/accounts',payload:{
 installId:randomUUID(),handle,clientVersion:'1.0.0',acceptedTermsVersion:'2026-01-01',declaredAdult:true
}})).statusCode
const holder=await db.pool.connect()
try{
 await db.pool.query(`CREATE TABLE gate(i int); CREATE FUNCTION pause() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 IF NEW.handle = 'astra_first' THEN PERFORM pg_sleep(5);
 ELSIF NEW.handle <> 'astra_second' THEN PERFORM 1 FROM gate; END IF;
 RETURN NEW; END $$;
 CREATE CONSTRAINT TRIGGER pause AFTER INSERT ON accounts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pause()`)
 await holder.query('BEGIN')
 await holder.query('LOCK TABLE gate IN ACCESS EXCLUSIVE MODE')
 await app.ready()
 const others=['one','two','three','four','five'].map(h=>post('busy_'+h))
 const a=post('astra_first')
 let pid
 for(let i=0;i<100;i++){
   const {rows}=await db.pool.query("SELECT pid,wait_event,wait_event_type FROM pg_stat_activity WHERE application_name=$1 AND query='COMMIT' AND state='active'",[tag])
   if(rows.filter(r=>r.wait_event_type==='Lock').length===5 && rows.some(r=>r.wait_event==='PgSleep')){
     pid=rows.find(r=>r.wait_event==='PgSleep').pid
     break
   }
   await wait(15)
 }
 assert.ok(pid)
 const b=post('astra_second')
 await wait(120)
 const {rows}=await db.pool.query("SELECT pg_terminate_backend(pid) AS ok FROM pg_stat_activity WHERE application_name=$1 AND pid=$2 AND query='COMMIT' AND wait_event='PgSleep'",[tag,pid])
 assert.equal(rows[0]?.ok,true)
 const statuses=await Promise.all([a,b])
 await holder.query('ROLLBACK')
 console.log({statuses,others:await Promise.all(others)})
 assert.equal(statuses[1],201,'queued registration should succeed')
}finally{
 await holder.query('ROLLBACK')
 holder.release()
 await app.close()
 await db.close()
}
