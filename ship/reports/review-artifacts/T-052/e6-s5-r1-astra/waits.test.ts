import {it,expect} from 'vitest'
import {pair,seed,people,suite,removed,line,step,snapshot,sql} from './fixture'
import {idleMedia} from '@src/pair-lock-harness'
import {Delivery} from '@src/delivery'
import {retryRoomCleanup} from '@src/rooms/media'
import {lockPairKeys,transact} from '@src/db'
import {expireCall,finishCall,lockCall} from '@src/calls/routes'
import {deleteExpiredReports} from '@src/safety/routes'
const on=()=>({...suite,media:idleMedia,delivery:new Delivery(undefined),warnRoomCleanup:()=>{},rate:{},config:{...suite.config,FRIEND_CALLS_ENABLED:true}})
const delay=ms=>new Promise(r=>setTimeout(r,ms))
async function reported(n){
 const p=await pair(),ids=await seed(p,'ended',n)
 await sql("INSERT INTO reports(id,reporter,target,context,category,call_id,created_at,retain_until) SELECT 'rpt_'||right(id,24),callee,caller,'call','other',id,now()-interval '90 days',now()-interval '1 day' FROM calls WHERE friendship_id=$1",[p.id])
 await removed(p.id,49);await line(-48)
 return {...p,ids}
}
it('seven independent report locks exhaust shared deadline, rollback, resume',async()=>{
 const p=await reported(7),before=await snapshot(p.ids)
 const holders=new Map()
 let result
 try{
  for(const id of p.ids){
   const c=await suite.pool.connect()
   await c.query('BEGIN')
   holders.set((await c.query('SELECT pg_backend_pid() pid FROM reports WHERE call_id=$1 FOR UPDATE',[id])).rows[0].pid,c)
  }
  const start=performance.now(),pending=step(p.id).then(x=>result=x,e=>result={code:e.code,msg:e.message})
  while(!result&&performance.now()-start<2000){
   const waiting=(await sql("SELECT unnest(pg_blocking_pids(pid)) pid FROM pg_stat_activity WHERE application_name=current_schema() AND query LIKE 'DELETE FROM calls%'")).rows[0]
   if(waiting&&holders.has(waiting.pid)){
    await delay(165)
    await holders.get(waiting.pid).query('COMMIT')
    console.log('released after',performance.now()-start)
   }else await delay(3)
  }
  await pending
  console.log(result)
 }finally{for(const c of holders.values()){await c.query('ROLLBACK');c.release()}}
 expect(result.code).toBe('57014')
 expect(await snapshot(p.ids)).toEqual(before)
 expect((await step(p.id)).deleted).toBe(7)
})
it('opposite report order, real purge, new transaction succeeds',async()=>{
 const p=await reported(2)
 const visits=[]
 const cleanup=await suite.pool.connect()
 try{
   await cleanup.query('BEGIN')
   const second=(await sql('SELECT id FROM calls WHERE friendship_id=$1 ORDER BY ctid',[p.id])).rows[1].id
   const pid=(await cleanup.query('SELECT pg_backend_pid() pid FROM reports WHERE call_id=$1 FOR UPDATE',[second])).rows[0].pid
   const running=(await import('@src/safety/erase/call-step')).eraseCallStep({connect:async()=>{visits.push(performance.now());return suite.pool.connect()}},p.id)
   await expect.poll(async()=>(await sql('SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))',[pid])).rowCount,{interval:4}).toBe(1)
   const purge=deleteExpiredReports(cleanup)
   await expect.poll(async()=>(await sql("SELECT count(*)::int n FROM pg_stat_activity WHERE application_name=current_schema() AND cardinality(pg_blocking_pids(pid))>0")).rows[0].n,{interval:3,timeout:180}).toBe(2)
   const count=await purge;await cleanup.query('COMMIT')
   expect(await running).toEqual({status:'deleted_batch',deleted:2})
   expect(count).toBe(2)
   console.log('attempts',visits.length,'between',visits[1]-visits[0])
   expect(visits.length).toBe(2)
 }finally{await cleanup.query('ROLLBACK');cleanup.release()}
})
it.each(['report','block','closure'])('%s is already in progress when S5 starts',async kind=>{
 const p=await pair(),[id]=await seed(p,'ended')
 await removed(p.id,49);await line(kind==='report'?-50:-48)
 let s
 const reply=await people.whileHeld(db=>kind==='report'?db.query('LOCK TABLE reports IN SHARE MODE'):kind==='closure'?db.query('SELECT 1 FROM sessions WHERE account_id=$1 FOR UPDATE',[p.caller.accountId]):db.query('LOCK TABLE blocks IN SHARE MODE'),
 ()=>kind==='report'?people.send('POST','/v1/reports',p.callee,{targetAccountId:p.caller.accountId,callId:id,context:'call',category:'other'}):kind==='closure'?people.send('DELETE','/v1/account',p.caller):people.block(p.caller,p.callee),async()=>{
  await line(-48)
  s=step(p.id)
  if(kind==='closure')await s
  else await expect.poll(async()=>(await sql("SELECT count(*)::int n FROM pg_stat_activity WHERE application_name=current_schema() AND cardinality(pg_blocking_pids(pid))>0")).rows[0].n,{interval:3,timeout:180}).toBe(2)
 })
 expect(reply.statusCode).toBe(kind==='closure'?200:204)
 expect((await s).deleted).toBe(1)
 if(kind==='report')expect((await sql('SELECT call_answered FROM reports WHERE call_id=$1',[id])).rows).toEqual([{call_answered:true}])
})
it.each(['accepted','ringing'])('%s finishes under lock then callbacks run after S5',async state=>{
 const p=await pair(),[id]=await seed(p,state)
 if(state==='ringing')await people.ringOut(suite.pool,id)
 await removed(p.id,49);await line(-48)
 const sent=[],callbacks=[],services=on()
 services.delivery={event:async(_,ev)=>sent.push(ev.type),standard:async(_,ev,ok)=>{if(await ok())sent.push(ev.kind)}}
 const deliver=(accounts,fn)=>accounts.forEach(a=>callbacks.push(()=>fn(a)))
 let running
 await transact(suite.pool,async db=>{
  const {call,now}=await lockCall(db,id)
  if(state==='accepted')await finishCall(db,deliver,services,call,'ended','lost','later')
  else await expireCall(db,services,deliver,call,now,'later')
  running=step(p.id)
  await expect.poll(async()=>(await sql("SELECT count(*)::int n FROM pg_stat_activity WHERE application_name=current_schema() AND cardinality(pg_blocking_pids(pid))>0")).rows[0].n,{interval:3,timeout:180}).toBe(1)
 })
 expect((await running).status).toBe('waits_for_room')
 await retryRoomCleanup(services)
 expect((await step(p.id)).deleted).toBe(1)
 for(const send of callbacks)await send()
 expect(sent).toEqual(state==='accepted'?['call.ended','call.ended']:['call.expired','call.expired','call.missed'])
 expect((await snapshot([id])).map(x=>x.length)).toEqual([0,0,1])
})
