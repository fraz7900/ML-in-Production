import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import { isolatedDatabase } from '../../projects/yaarian/services/backend/src/test-db.ts'
import { buildApp } from '../../projects/yaarian/services/backend/src/app.ts'
import { idleMedia } from '../../projects/yaarian/services/backend/src/pair-lock-harness.ts'
import { callPeople } from '../../projects/yaarian/services/backend/src/test-call-ends.ts'
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_a2_test')
const s=await isolatedDatabase()
const {pool,redisPrefix}=s
let closes=0
const media={...idleMedia,close:async()=>{closes++;await wait(250)}}
const app=buildApp({pool,redisPrefix,config:s.config,media})
const p=callPeople(app,pool)
try {
 for(const first of ['session','account']){
  const who=await p.person()
  const c=await pool.connect()
  try {
   await c.query("BEGIN")
   const pid=(await c.query("SELECT pg_backend_pid() AS pid")).rows[0].pid
   await c.query("SELECT 1 FROM sessions WHERE account_id=$1 FOR UPDATE",[who.accountId])
   const pending=async n=>{
    for(let i=0;i<100;i++){
     const {rowCount}=await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1 AND wait_event_type='Lock' AND query LIKE 'DELETE FROM sessions%' AND cardinality(pg_blocking_pids(pid))>0",[redisPrefix])
     if(rowCount===n)return
     await wait(10)
    }
    throw Error("missing session wait "+n)
   }
   const a=Promise.resolve(p.send('DELETE','/v1/'+first,who))
   await pending(1)
   const b=Promise.resolve(p.send('DELETE',first==='session'?'/v1/account':'/v1/session',who))
   await pending(2)
   await c.query('COMMIT')
   const codes=await Promise.all([a,b].map(async r=>(await r).statusCode))
   const status=(await pool.query("SELECT status FROM accounts WHERE id=$1",[who.accountId])).rows[0].status
   console.log('first waiting',first,codes,status)
  } finally {await c.query('ROLLBACK');c.release()}
 }
 for(const how of ['block','delete','block','delete']){
  const {caller,callee,id}=await p.friendCall('accepted')
  const r=how==='block'?await p.block(caller,callee):await p.send('DELETE','/v1/account',caller)
  assert.equal(r.statusCode,how==='block'?204:200)
  const before=closes
  const start=performance.now()
  const end=await p.action(callee,id,'end')
  console.log(how,'then End',end.statusCode,'elapsed ms',Math.round(performance.now()-start),'media closes during End',closes-before)
  assert.equal(end.statusCode,200)
 }
} finally {await app.close();await s.close()}
