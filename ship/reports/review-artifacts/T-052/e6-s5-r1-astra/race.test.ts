import {it,expect,vi} from 'vitest'
import {pair,seed,people,suite,removed,line,step,snapshot,sql,work} from './fixture'
import {idleMedia} from '@src/pair-lock-harness'
import {Delivery} from '@src/delivery'
import {retryRoomCleanup} from '@src/rooms/media'
import {processInboxEvent,retryInbox} from '@src/rooms/join-check'
import {createOccupancy} from '@src/rooms/occupancy'
import {sweepPass} from '@src/rooms/sweep'
import {lockPairKeys,transact} from '@src/db'
import {finishCall,lockCall,deliverRing,reconcileAcceptedCalls} from '@src/calls/routes'
import {seedPracticeCall} from '@src/test-practice-call'
const on=(media=idleMedia)=>({...suite,media,delivery:new Delivery(undefined),warnRoomCleanup:()=>{},rate:{},config:{...suite.config,FRIEND_CALLS_ENABLED:true}})
async function setup(count=1){
 const p=await pair(), ids=await seed(p,'ended',count)
 await removed(p.id,49); await line(-48)
 return {...p,ids,name:ids[0]}
}
const inbox=(id,kind='room_started')=>sql("INSERT INTO livekit_inbox(event_id,kind,event_created_at,room_name,room_sid,identity,participant_sid) VALUES ($1,$2,0,$1,'RM_1','i','p')",[id,kind])
const report=(p)=>people.send('POST','/v1/reports',p.callee,{targetAccountId:p.caller.accountId,callId:p.name,context:'call',category:'other'})
const hold=(p,table='calls')=>(db)=>db.query('SELECT 1 FROM '+table+' WHERE '+(table==='calls'?'id':'call_id')+'=$1 FOR UPDATE',[p.name])
it('open, exact cutoff, missing line, then restored with 1 microsecond clearance',async()=>{
 const p=await pair(), ids=await seed(p,'ended')
 const kept=await snapshot(ids)
 await line(-49);expect((await step(p.id)).status).toBe('not_due')
 await sql('UPDATE friendships SET removed_at=(SELECT line FROM erase_line) WHERE id=$1',[p.id])
 expect((await step(p.id)).status).toBe('not_due')
 await sql('DELETE FROM erase_line')
 expect((await step(p.id)).status).toBe('not_due')
 expect(await snapshot(ids)).toEqual(kept)
 await sql("INSERT INTO erase_line SELECT 1, removed_at+interval '1 microsecond' FROM friendships WHERE id=$1",[p.id])
 expect((await step(p.id)).deleted).toBe(1)
})
it('valid practice and open rows plus talk requests are unchanged',async()=>{
 const p=await setup()
 const ids=[]
 for(const kind of ['practice','open'])ids.push((await seedPracticeCall(suite.pool,p.caller.accountId,p.callee.accountId,{kind,state:'ended',endedAt:new Date(),endKind:'hangup'})).callId)
 const read=async()=>[await snapshot(ids),(await sql('SELECT xmin::text,to_jsonb(r) FROM talk_requests r ORDER BY id')).rows]
 const before=await read()
 expect((await step(p.id)).deleted).toBe(1)
 expect(await read()).toEqual(before)
 expect(await work(p.id)).toBe(false)
})
it.each(['room_started','participant_joined'])('inbox %s commits while participant delete waits',async kind=>{
 const p=await setup(2),before=await snapshot(p.ids)
 const r=await people.whileHeld(hold(p,'call_participants'),()=>step(p.id),()=>inbox(p.name,kind))
 expect(r).toEqual({status:'waits_for_room',deleted:0})
 expect(await snapshot(p.ids)).toEqual(before)
 await retryInbox(on()); await retryRoomCleanup(on())
 expect((await step(p.id)).deleted).toBe(2)
})
it.each(['room_started','participant_joined'])('late %s after final snapshot while updating a report',async kind=>{
 const p=await pair(),[name]=await seed(p,'ended');p.name=name
 expect((await report(p)).statusCode).toBe(204)
 await removed(p.id,49);await line(-48)
 let listed=true, sent
 const media={...idleMedia,rooms:async()=>listed?[{name,sid:'RM_1',metadata:''}]:[],close:async()=>{listed=false}}
 const r=await people.whileHeld(hold(p,'reports'),()=>step(p.id),async()=>{
   await inbox(name,kind)
   sent=processInboxEvent(on(media),name).catch(e=>String(e))
   await expect.poll(async()=>(await sql("SELECT count(*)::int n FROM pg_stat_activity WHERE application_name=current_schema() AND cardinality(pg_blocking_pids(pid))>0")).rows[0].n,{interval:3,timeout:180}).toBe(2)
 })
 expect(r.deleted).toBe(1)
 console.log(kind,await sent)
 await retryInbox(on(media))
 expect(listed).toBe(false)
 expect((await sql("SELECT 1 FROM livekit_inbox WHERE room_name=$1",[name])).rowCount).toBe(0)
 expect((await snapshot([name])).map(x=>x.length)).toEqual([0,0,1])
})
it.each(['sending','ambiguous','released'])('reconcile %s',async state=>{
 const p=await setup()
 await sql("INSERT INTO room_provisioning(call_id,kind,nonce,state) VALUES ($1,'repair','n',$2)",[p.name,state])
 await sql("INSERT INTO room_cleanup(call_id) VALUES ($1)",[p.name])
 await retryRoomCleanup(on())
 if(state!=='released'){
  expect((await step(p.id)).status).toBe('waits_for_room')
  await sql("UPDATE room_provisioning SET state='released' WHERE call_id=$1",[p.name])
  await sql('UPDATE room_cleanup SET retry_at=now() WHERE call_id=$1',[p.name])
  expect((await step(p.id)).status).toBe('waits_for_room')
  await retryRoomCleanup(on())
 }
 expect((await step(p.id)).deleted).toBe(1)
})
it.each([true,false])('inventory sweep starts on either side of deletion, pending first %s',async first=>{
 const p=await setup(),room={name:p.name,sid:'RM_inv',metadata:''}
 let listed=[room],seen=0
 const media={...idleMedia,rooms:async()=>listed,close:async()=>{seen++;listed=[]}}
 if(first)await inbox(p.name)
 expect((await step(p.id)).status).toBe(first?'waits_for_room':'deleted_batch')
 await sweepPass(on(media));await retryInbox(on(media))
 expect(seen).toBeGreaterThan(0);expect(listed).toEqual([])
 expect((await step(p.id)).deleted).toBe(first?1:0)
})
it.each(['block','report','delete','end'])('S5 holds pair during %s',async kind=>{
 const p=await setup()
 let sent
 const result=await people.whileHeld(hold(p),()=>step(p.id),async()=>{
   sent=Promise.resolve(kind==='block'?people.block(p.callee,p.caller):kind==='report'?report(p):kind==='delete'?people.send('DELETE','/v1/account',p.caller):people.action(p.caller,p.name,'end'))
   if(kind==='block'||kind==='report')await expect.poll(async()=>(await sql("SELECT count(*)::int n FROM pg_stat_activity WHERE application_name=current_schema() AND cardinality(pg_blocking_pids(pid))>0")).rows[0].n,{interval:3,timeout:180}).toBe(2)
   else await sent
 })
 expect(result.deleted).toBe(1)
 expect((await sent).statusCode).toBe({block:204,report:404,delete:200,end:404}[kind])
 await deliverRing(on(),p.name);await reconcileAcceptedCalls(on())
 expect((await snapshot(p.ids)).map(x=>x.length)).toEqual([0,0,1])
})
it('occupancy rechecks after call ended and was erased',async()=>{
 const p=await pair(), [name]=await seed(p,'accepted')
 await removed(p.id,49);await line(-48)
 const loop=createOccupancy()
 for(let i=0;i<10;i++)await loop.pass(on(),()=>3000*i)
 const media={...idleMedia,participants:async()=>{
  expect((await step(p.id)).status).toBe('waits_for_room')
  await transact(suite.pool,async db=>{
   const {call}=await lockCall(db,name)
   await finishCall(db,()=>{},on(),call,'ended','lost','later')
  })
  await retryRoomCleanup(on())
  expect((await step(p.id)).deleted).toBe(1)
  return []
 }}
 await loop.pass(on(media),()=>30000)
 expect((await snapshot([name])).map(x=>x.length)).toEqual([0,0,1])
})
