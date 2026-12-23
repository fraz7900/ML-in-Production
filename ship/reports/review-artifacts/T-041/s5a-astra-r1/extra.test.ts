import { endLiveCall } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/services/backend/src/calls/end.ts"
import { lockCall } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/services/backend/src/calls/routes.ts"
import { buildApp } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/services/backend/src/app.ts"
import { lockMembership, transact } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/services/backend/src/db.ts"
import { Delivery } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/services/backend/src/delivery.ts"
import { createOccupancy } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/services/backend/src/rooms/occupancy.ts"
import { idleMedia } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/services/backend/src/pair-lock-harness.ts"
import { isolatedDatabase } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/services/backend/src/test-db.ts"
import { callPeople } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/services/backend/src/test-call-ends.ts"
let suite, app, p, pool, spy
beforeAll(async()=>{
 suite=await isolatedDatabase()
 pool=suite.pool
 spy=vi.spyOn(Delivery.prototype,"event")
 app=buildApp({pool,config:{...suite.config,CALL_RING_TIMEOUT_SECONDS:60},redisPrefix:suite.redisPrefix,media:idleMedia})
 p=callPeople(app,pool)
 await app.ready()
})
afterAll(async()=>{spy?.mockRestore(); await app?.close(); await suite?.close()})
async function row(id){
 return (await pool.query("SELECT state,end_kind FROM calls WHERE id=$1",[id])).rows[0]
}
it.each(["decline","opposite","occupancy","block-first"])("queued writers %s",async mode=>{
 const c=mode==="decline"?await p.friendCall("ringing"):await p.practiceCall()
 const {caller:a,callee:b,id}=c
 const services={pool,config:suite.config,delivery:new Delivery(undefined),media:idleMedia}
 const o=createOccupancy()
 if(mode==="occupancy")for(let i=0;i<30;i+=6)await o.pass(services,()=>1000*i)
 const block=()=>p.block(a,b)
 const other=()=>mode==="decline"?p.action(b,id,"decline"):mode==="occupancy"?o.pass(services,()=>30000):p.block(b,a)
 let requests=[]
 await transact(pool,async db=>{
   await lockMembership(db,a.accountId,b.accountId)
   for(const run of mode==="block-first"?[block,other]:[other,block]){
     requests.push(Promise.resolve(run()))
     await expect.poll(async()=> (await pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'",[suite.redisPrefix])).rows[0].n,{interval:10,timeout:1300}).toBe(requests.length)
   }
 })
 const results=await Promise.all(requests)
 expect(results.map(x=>x?.statusCode)).toEqual([mode==="occupancy"?undefined:mode==="decline"?200:204,204])
 const state=mode==="decline"?"declined":"ended"
 expect(await row(id)).toEqual({state,end_kind:mode==="decline"?null:mode==="occupancy"?"lost":"blocked"})
 expect((await p.block(b,a)).statusCode).toBe(204)
 expect((await pool.query("SELECT 1 FROM blocks WHERE blocker=ANY($1)",[[a.accountId,b.accountId]])).rowCount).toBe(2)
 const events=()=>spy.mock.calls.filter(([,x])=>x.callId===id && ["call.ended","call.declined","call.cancelled","call.expired"].includes(x.type)).flatMap(([ids,x])=>ids.map(u=>[u,x.type,x.reason])).sort()
 await expect.poll(events).toEqual([a,b].map(u=>[u.accountId,"call."+state,mode==="decline"?undefined:mode==="occupancy"?"ended":"hangup"]).sort())
})
it("late guarded UPDATE defers cleanup on a ring expiring after the read",async()=>{
 const c=await p.friendCall("ringing")
 await p.ringOut(pool,c.id)
 const deliver=Object.assign(vi.fn(),{required:vi.fn()})
 await transact(pool,async db=>{
   const {call}=await lockCall(db,c.id)
   const r=await endLiveCall(db,deliver,{config:suite.config},call,new Date(call.ring_expires_at.getTime()-100),{cause:"staff",by:c.callee.accountId,closeRoom:"later"})
   expect(r.state).toBe("expired")
 })
 expect(deliver.required).not.toHaveBeenCalled()
 expect((await pool.query("SELECT 1 FROM room_cleanup WHERE call_id=$1",[c.id])).rowCount).toBe(1)
})
it("ordinary practice hangup repeats, report and block back",async()=>{
 const {caller,callee,id}=await p.practiceCall()
 for(const u of [caller,callee,caller]){
   const r=await p.action(u,id,"end")
   expect([r.statusCode,r.json().state]).toEqual([200,"ended"])
 }
 expect(await row(id)).toEqual({state:"ended",end_kind:"hangup"})
 expect((await p.send("POST","/v1/reports",callee,{targetAccountId:caller.accountId,context:"call",category:"other",callId:id})).statusCode).toBe(204)
 expect((await p.block(callee,caller)).statusCode).toBe(204)
 expect(await row(id)).toEqual({state:"ended",end_kind:"hangup"})
})
