import {it,expect} from 'vitest'
import {randomUUID} from 'node:crypto'
import {pair,seed,people,suite,removed,line,step,snapshot,sql} from './fixture'
import {idleMedia} from '@src/pair-lock-harness'
import {Delivery} from '@src/delivery'
import {retryRoomCleanup,recordRoomCleanup} from '@src/rooms/media'
import {retryInbox,joinChecker,drainDetached} from '@src/rooms/join-check'
import {buildWebhookApp} from '@src/rooms/webhook'
import {postSigned} from '@src/join-fixtures'
import {createOccupancy} from '@src/rooms/occupancy'
import {transact} from '@src/db'
const on=(media=idleMedia)=>({...suite,media,delivery:new Delivery(undefined),warnRoomCleanup:()=>{},rate:{},config:{...suite.config,FRIEND_CALLS_ENABLED:true}})
it.each(['room_started','participant_joined'])('real webhook %s while eraser has selected rows',async kind=>{
 const p=await pair(),[name]=await seed(p,'ended')
 await removed(p.id,49);await line(-48)
 let rooms=[{name,sid:'RM_'+randomUUID(),metadata:''}],participants=[{identity:'a',sid:'PA_'+randomUUID()}]
 const event={id:'EV_'+randomUUID(),event:kind,createdAt:Math.floor(Date.now()/1000),room:rooms[0],...(kind==='room_started'?{}:{participant:participants[0]})}
 const media={...idleMedia,rooms:async()=>rooms,participants:async()=>participants,remove:async()=>{participants=[]},close:async()=>{participants=[];rooms=[]}}
 const s=on(media),app=buildWebhookApp({...s,...joinChecker(s)})
 await app.listen({host:'127.0.0.1',port:0})
 try{
   let send
   const r=await people.whileHeld(db=>db.query('SELECT 1 FROM call_participants WHERE call_id=$1 FOR UPDATE',[name]),()=>step(p.id),async()=>{
    send=postSigned(app.server.address().port,event)
    await expect.poll(async()=>(await sql("SELECT count(*)::int n FROM livekit_inbox WHERE state='pending' AND room_name=$1",[name])).rows[0].n,{interval:4,timeout:200}).toBe(1)
   })
   expect((await send).status).toBe(204)
   expect(r.status).toBe('waits_for_room')
   await drainDetached(s);await retryRoomCleanup(s);await retryInbox(s)
   expect(rooms).toHaveLength(0);expect(participants).toHaveLength(0)
   expect((await step(p.id)).deleted).toBe(1)
   expect((await postSigned(app.server.address().port,event)).status).toBe(204)
   expect((await snapshot([name])).map(x=>x.length)).toEqual([0,0,1])
 }finally{await app.close()}
})
it('cleanup arrives after SELECT snapshot but before row lock',async()=>{
 const p=await pair(),ids=await seed(p,'ended')
 await removed(p.id,49);await line(-48)
 const before=await snapshot(ids)
 const r=await people.whileHeld(async db=>{
   await db.query('SELECT 1 FROM calls WHERE id=$1 FOR UPDATE',ids)
   await recordRoomCleanup(db,ids[0])
 },()=>step(p.id))
 expect(r.status).toBe('waits_for_room')
 expect(await snapshot(ids)).toEqual(before)
 await retryRoomCleanup(on())
 expect((await step(p.id)).deleted).toBe(1)
})
it('cleanup RPC outstanding while S5 checks a second batch',async()=>{
 const p=await pair(),ids=await seed(p,'ended',2)
 await removed(p.id,49);await line(-48)
 await transact(suite.pool,db=>recordRoomCleanup(db,ids[0]))
 const stop=Promise.withResolvers(),entered=Promise.withResolvers()
 const running=retryRoomCleanup(on({...idleMedia,close:async()=>{entered.resolve();await stop.promise}}))
 try{
  await entered.promise
  expect((await step(p.id)).deleted).toBe(1)
  expect((await step(p.id)).status).toBe('waits_for_room')
  expect((await snapshot([ids[0]])).map(x=>x.length)).toEqual([1,2,1])
 }finally{stop.resolve();await running}
 expect((await step(p.id)).deleted).toBe(1)
})
it('occupancy ends live call after S5 deleted historical call',async()=>{
 const p=await pair(),[name]=await seed(p,'accepted')
 await seed(p,'ended');await removed(p.id,49);await line(-48)
 const loop=createOccupancy()
 for(let i=0;i<10;i++)await loop.pass(on(),()=>3000*i)
 expect((await step(p.id)).deleted).toBe(1)
 await loop.pass(on(),()=>30000)
 expect((await sql('SELECT state FROM calls WHERE id=$1',[name])).rows).toEqual([{state:'ended'}])
 await retryRoomCleanup(on())
 expect((await step(p.id)).deleted).toBe(1)
})
it('unrelated FK errors are not room work',async()=>{
 const p=await pair(),ids=await seed(p,'ended')
 await removed(p.id,49);await line(-48)
 await sql('CREATE TABLE extra_ref (ref text REFERENCES calls(id))')
 await sql('INSERT INTO extra_ref VALUES ($1)',ids)
 const before=await snapshot(ids)
 await expect(step(p.id)).rejects.toMatchObject({code:'23503',constraint:'extra_ref_ref_fkey'})
 expect(await snapshot(ids)).toEqual(before)
})
it('line lost and restored while row held',async()=>{
 const p=await pair(),ids=await seed(p,'ended')
 await removed(p.id,49);await line(-48)
 const before=await snapshot(ids)
 const r=await people.whileHeld(db=>db.query('SELECT 1 FROM calls WHERE id=$1 FOR UPDATE',ids),()=>step(p.id),()=>sql('DELETE FROM erase_line'))
 expect(r.status).toBe('not_due')
 expect(await snapshot(ids)).toEqual(before)
 await sql("INSERT INTO erase_line VALUES(1,now()-interval '48 hours')")
 expect((await step(p.id)).deleted).toBe(1)
})
