// Run from services/backend with node --import tsx <path>. Only local isolated test DB.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
process.env.DEPLOY_ENV='test'
const { isolatedDatabase } = await import(process.cwd()+'/src/test-db.ts')
const { buildApp, createAppPool } = await import(process.cwd()+'/src/app.ts')
const { transact } = await import(process.cwd()+'/src/db.ts')
const db = await isolatedDatabase()
const tag='astra_'+randomUUID()
const make = () => createAppPool(db.config.DATABASE_URL,1,tag)
const pools={foreground:make(),maintenance:make(),delivery:make(),preAuth:make()}
const lines=[]
const app=buildApp({config:db.config,pools,log:x=>lines.push(x)})
async function kill(pid){
  const r=await db.pool.query('SELECT pg_terminate_backend(pid) AS ok FROM pg_stat_activity WHERE application_name=$1 AND pid=$2',[tag,pid])
  assert.equal(r.rows[0]?.ok,true)
}
async function active(sql){
 for(let i=0;i<100;i++){
   const r=await db.pool.query("SELECT pid FROM pg_stat_activity WHERE application_name=$1 AND query=$2 AND state='active' AND wait_event='PgSleep'",[tag,sql])
   if(r.rowCount===1) return r.rows[0].pid
   await sleep(15)
 }
 throw Error('did not observe sleep')
}
const result=p=>p.then(()=>'ok',e=>e.code??e.message)
try {
 for(const [key,p] of Object.entries(pools)){
   lines.length=0
   for(let i=0;i<25;i++){const c=await p.connect();assert.equal(c.listenerCount('error'),1);c.release()}
   const tx=await result(transact(p, async c=>{
     await c.query('SELECT 1')
     const failed=new Promise(resolve=>c.once('error',resolve))
     await kill(c.processID)
     await failed
     await sleep(50)
     await c.query('SELECT 2')
   }))
   await p.query('SELECT 3')
   console.log(key,'between statements',tx,'recovered, lines',lines.length)
 }
 const p=pools.foreground
 lines.length=0
 const sql="SELECT pg_sleep(4)"
 const call=result(p.query(sql))
 await kill(await active(sql))
 console.log('pool.query',await call)
 await sleep(150)
 console.log('pool.query lines',lines.length)
 await db.pool.query("CREATE TABLE probe(i int); CREATE FUNCTION delay() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(4); RETURN NEW; END $$; CREATE CONSTRAINT TRIGGER delay AFTER INSERT ON probe DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION delay()")
 lines.length=0
 let after=false
 const tx=result(transact(p, c=>c.query('INSERT INTO probe VALUES(1)'),{afterCommit:()=>{after=true}}))
 const pid=await active('COMMIT')
 let nextPid
 const next=result(transact(p,async c=>{nextPid=c.processID; await c.query('SELECT 1')}))
 assert.equal(p.waitingCount,1)
 const taken=[]
 p.on('acquire',c=>taken.push(c.processID))
 await kill(pid)
 console.log('COMMIT',await tx,'afterCommit',after,'queued unrelated transaction',await next,'same backend',taken[0]===pid,'operation reached',!!nextPid)
 await sleep(150)
 console.log('lines',lines.length,'retry',await result(p.query('SELECT 1')))
 const warm=make()
 await warm.query('SELECT 1')
 const app2=buildApp({pool:warm,config:db.config})
 const conn=await warm.connect()
 console.log('warm injected client error listeners',conn.listenerCount('error'))
 conn.release()
 await app2.close()
 await warm.end()
}finally{
 await app.close()
 await Promise.all(Object.values(pools).map(p=>p.end()))
 await db.close()
}
