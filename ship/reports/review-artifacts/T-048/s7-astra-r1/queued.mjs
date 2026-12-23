// From services/backend: node --import tsx <path>. A one-slot foreground pool creates contention with just two requests.
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
process.env.DEPLOY_ENV='test'
const {isolatedDatabase}=await import(process.cwd()+'/src/test-db.ts')
const {buildApp,createAppPool}=await import(process.cwd()+'/src/app.ts')
const db=await isolatedDatabase()
const tag='astra_'+randomUUID()
const p=createAppPool(db.config.DATABASE_URL,1,tag)
const lines=[]
const app=buildApp({pool:p,config:db.config,redisPrefix:db.redisPrefix,log:x=>lines.push(x)})
const ids=[]
p.on('acquire',c=>ids.push(c.processID))
const register=async handle=>(await app.inject({method:'POST',url:'/v1/accounts',payload:{
 installId:randomUUID(),handle,clientVersion:'1.0.0',acceptedTermsVersion:'2026-01-01',declaredAdult:true
}})).statusCode
async function until(check){
 for(let i=0;i<100;i++){const value=await check();if(value)return value;await sleep(10)}
 throw Error('precondition not met')
}
try{
 await db.pool.query(`CREATE FUNCTION hold_first() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN IF NEW.handle = 'astra_first' THEN PERFORM pg_sleep(5); END IF; RETURN NEW; END $$;
 CREATE CONSTRAINT TRIGGER hold_first AFTER INSERT ON accounts DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION hold_first()`)
 await app.ready()
 const a=register('astra_first')
 const pid=await until(async()=> (await db.pool.query("SELECT pid FROM pg_stat_activity WHERE application_name=$1 AND query='COMMIT' AND wait_event='PgSleep'",[tag])).rows[0]?.pid)
 const b=register('astra_second')
 await until(()=>p.waitingCount===1)
 const cut=await db.pool.query("SELECT pg_terminate_backend(pid) AS ok FROM pg_stat_activity WHERE application_name=$1 AND pid=$2 AND query='COMMIT' AND wait_event='PgSleep'",[tag,pid])
 assert.equal(cut.rows[0]?.ok,true)
 const statuses=await Promise.all([a,b])
 const retry=await register('astra_second')
 console.log({statuses,queuedGotDyingClient:ids[1]===pid,retry,retryFresh:ids[2]!==pid})
 assert.equal(statuses[1],201,'the unrelated request should succeed')
}finally{await app.close();await p.end();await db.close()}
