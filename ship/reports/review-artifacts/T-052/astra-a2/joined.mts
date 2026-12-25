import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import { isolatedDatabase } from '../../projects/yaarian/services/backend/src/test-db.ts'
import { buildApp } from '../../projects/yaarian/services/backend/src/app.ts'
import { idleMedia } from '../../projects/yaarian/services/backend/src/pair-lock-harness.ts'
import { callPeople } from '../../projects/yaarian/services/backend/src/test-call-ends.ts'
import { lift, suspend } from '../../projects/yaarian/services/backend/src/staff/decide.ts'
import { Delivery } from '../../projects/yaarian/services/backend/src/delivery.ts'
import { preserveReport } from '../../projects/yaarian/services/backend/src/safety/routes.ts'
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_a2_test')
const s=await isolatedDatabase()
const {pool,redisPrefix}=s
const app=buildApp({pool,redisPrefix,config:s.config,media:idleMedia})
const old=buildApp({pool,redisPrefix,config:{...s.config,MIN_CLIENT_VERSION:'2.0.0'},media:idleMedia})
const people=callPeople(app,pool)
const legacy=callPeople(old,pool)
const staff={pool,delivery:new Delivery(undefined)}
const read=async(sql,args=[])=>(await pool.query(sql,args)).rows
const remove=u=>people.send('DELETE','/v1/account',u)
const pause=u=>suspend(staff,'s1',u.accountId,{reason:'rules',until:new Date(Date.now()+3600000)})
const ordered=async(u,first,second)=>{
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  await c.query('SELECT pg_advisory_xact_lock(0,lock_seq) FROM accounts WHERE id=$1',[u.accountId])
  const until=async n=>{
   for(let tries=0;tries<80;tries++){
    const rows=await read("SELECT 1 FROM pg_locks l JOIN accounts a ON a.lock_seq=l.objid::int WHERE a.id=$1 AND l.locktype='advisory' AND l.classid=0 AND NOT l.granted AND l.database=(SELECT oid FROM pg_database WHERE datname=current_database())",[u.accountId])
    if(rows.length===n)return
    await wait(10)
   }
   throw Error('waiters '+n)
  }
  const a=Promise.resolve(first())
  await until(1)
  const b=Promise.resolve(second())
  await until(2)
  await c.query('COMMIT')
  return await Promise.all([a,b])
 }finally{await c.query('ROLLBACK');c.release()}
}
try {
 const x=await people.person()
 assert.equal((await pause(x)).answer,'done')
 for (const url of ['/v1/account/status','/v1/discovery?languages=en','/v1/friendships']){
  const r=await legacy.send('GET',url,x)
  console.log('old barred',url,r.statusCode,r.json().error)
 }
 for(const url of ['/v1/account','/v1/account']){
  const r=await legacy.send('DELETE',url,x)
  assert.equal(r.statusCode,200)
 }
 for(const url of ['/v1/account/status','/v1/discovery?languages=en','/v1/friendships']){
  const r=await legacy.send('GET',url,x)
  console.log('old after deletion',url,r.statusCode,r.json().error)
 }
 const a=await people.person(), b=await people.person()
 const profiles=await Promise.all(Array.from({length:6},async()=>await people.person()))
 profiles.sort((p,q)=>p.accountId<q.accountId?-1:1)
 const gone=profiles[2]
 await read("UPDATE accounts SET profile_set=true WHERE id=ANY($1)",[profiles.map(p=>p.accountId)])
 const path='/v1/discovery?languages=en&limit=2'
 const page=async(who,cursor='')=>{
  const r=await people.send('GET',path+(cursor?'&cursor='+encodeURIComponent(cursor):''),who)
  assert.equal(r.statusCode,200)
  return r.json()
 }
 const ca=(await page(a)).nextCursor,cb=(await page(b)).nextCursor
 const rest=async(who,cur)=>{
  const pages=[]
  while(cur && pages.length<6){
   const p=await page(who,cur)
   pages.push(p.items.map(q=>q.accountId))
   cur=p.nextCursor
  }
  return pages
 }
 const id=await people.enabled(gone,b)
 const [msg]=await read("SELECT id FROM messages WHERE friendship_id=$1 AND sender=$2",[id,gone.accountId])
 assert.equal((await people.block(gone,a)).statusCode,204)
 const blocked=await rest(a,ca)
 assert.equal((await remove(gone)).statusCode,200)
 const erased=await rest(b,cb)
 assert.deepEqual(erased,blocked)
 assert.deepEqual(erased.flat(),profiles.slice(3).map(q=>q.accountId))
 console.log('discovery after saved cursor, block and deletion equal',erased.map(q=>q.length))
 const report=await people.send('POST','/v1/reports',b,{targetAccountId:gone.accountId,context:'chat',category:'other',messageId:msg.id})
 assert.equal(report.statusCode,204)
 const [rpt]=await read("SELECT id FROM reports WHERE message_id=$1",[msg.id])
 assert(await preserveReport(pool,rpt.id))
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  await assert.rejects(c.query('DELETE FROM messages WHERE id=$1',[msg.id]),{code:'23503'})
  console.log('post-deletion report 204, retained message foreign key 23503')
 } finally {await c.query('ROLLBACK');c.release()}
 for(const first of [true,false]){
  const u=await people.person()
  assert.equal((await pause(u)).answer,'done')
  const del=()=>remove(u),undo=()=>lift(staff,'s1',u.accountId)
  const pair=await ordered(u,first?del:undo,first?undo:del)
  const [state]=await read("SELECT status, install_hash IS NULL AS freed FROM accounts WHERE id=$1",[u.accountId])
  assert.deepEqual(state,{status:'closed',freed:true})
  console.log('lift and delete, deletion first?',first,pair.map(x=>x.answer??x.statusCode),state)
 }
 const u=await people.person()
 assert.equal((await pause(u)).answer,'done')
 const [original]=await read("SELECT suspended_until::text AS until FROM accounts WHERE id=$1",[u.accountId])
 const [deletion,decision]=await ordered(u,()=>remove(u),()=>suspend(staff,'s1',u.accountId,{reason:'spam',until:'until_lifted'}))
 assert.equal(deletion.statusCode,200)
 const [state]=await read("SELECT status,status_reason,suspended_until IS NULL AS indefinite,install_hash IS NOT NULL AS held FROM accounts JOIN account_erasures ON accounts.id=account_erasures.account_id WHERE accounts.id=$1",[u.accountId])
 console.log('delete then re-suspend',decision.answer,state)
 // E4 owner clarified that no_living_account is for deletion while active.
 assert.equal(decision.answer,'done')
 assert.deepEqual(state,{status:'suspended',status_reason:'spam',indefinite:true,held:true})
 assert.deepEqual(await read("SELECT suspended_until::text AS until FROM staff_log WHERE account_id=$1 ORDER BY n",[u.accountId]),[original,{until:null}])
 assert(original.until)
 assert.equal((await lift(staff,'s1',u.accountId)).answer,'done')
 assert.deepEqual(await read("SELECT status,install_hash IS NULL AS freed FROM accounts WHERE id=$1",[u.accountId]),[{status:'closed',freed:true}])
 assert.equal((await pause(u)).answer,'no_living_account')
 console.log('original end preserved, lift closed and freed, later suspension refused')
} finally {await old.close();await app.close();await s.close()}
