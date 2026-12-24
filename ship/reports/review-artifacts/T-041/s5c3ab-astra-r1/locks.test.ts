import {buildApp} from "../../projects/yaarian/services/backend/src/app.ts"
import {callPeople} from "../../projects/yaarian/services/backend/src/test-call-ends.ts"
import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts"
import {idleMedia} from "../../projects/yaarian/services/backend/src/pair-lock-harness.ts"
import {RateLimiter} from "../../projects/yaarian/services/backend/src/limits.ts"
import {lockPairKeys} from "../../projects/yaarian/services/backend/src/db.ts"
import {Delivery} from "../../projects/yaarian/services/backend/src/delivery.ts"
import {mustEndPasses} from "../../projects/yaarian/services/backend/src/calls/must-end.ts"
import {createOccupancy} from "../../projects/yaarian/services/backend/src/rooms/occupancy.ts"
let suite,pool,app,p,probe;
const events=vi.spyOn(Delivery.prototype,'event');
beforeAll(async()=>{
 vi.spyOn(RateLimiter.prototype,'check').mockResolvedValue();
 suite=await isolatedDatabase();pool=suite.pool
 app=buildApp({config:{...suite.config,CALL_RING_TIMEOUT_SECONDS:60},pool,redisPrefix:suite.redisPrefix,media:{...idleMedia,probe:id=>probe(id)}})
 p=callPeople(app,pool)
},20000)
afterAll(async()=>{await app?.close();await suite?.close();vi.restoreAllMocks()},20000)
beforeEach(()=>{probe=async id=>(await pool.query("SELECT room_sid AS sid,room_nonce AS nonce FROM calls WHERE id=$1",[id])).rows[0]})

async function waiter(pid,pattern){
 for(let i=0;i<600;i++){
  const r=await pool.query("SELECT pid FROM pg_stat_activity WHERE application_name=current_setting('application_name') AND $1=ANY(pg_blocking_pids(pid)) AND query ILIKE $2",[pid,pattern])
  if(r.rowCount)return r.rows[0].pid
 }
 throw Error("wait not observed: "+pattern)
}
for(const closingFirst of [false,true]){
 it.each(["accept","decline","end","block","occupancy","must-end"])("closing first "+closingFirst+" beside %s",async act=>{
  const ringing=["accept","decline"].includes(act)
  const c=await p.friendCall(ringing?"ringing":"accepted")
  const close=await p.closing(c.caller)
  const services={pool,media:idleMedia,delivery:new Delivery(),config:suite.config,warnRoomCleanup:()=>{}}
  const o=createOccupancy()
  if(act==="occupancy")for(let t=0;t<=27;t+=3)await o.pass(services,()=>1000*t)
  if(act==="must-end")await pool.query("UPDATE accounts SET status='suspended' WHERE id=$1",[c.callee.accountId])
  const other=async()=>{
   if(act==="occupancy")return o.pass(services,()=>30000)
   if(act==="must-end")return mustEndPasses(services,new AbortController().signal)()
   if(act==="block")return p.block(c.callee,c.caller)
   return p.action(c.callee,c.id,act)
  }
  const h=await pool.connect()
  let a,b;
  try{
   await h.query("BEGIN")
   const pid=(await h.query("select pg_backend_pid() pid")).rows[0].pid
   if(closingFirst){
    await h.query("SELECT 1 FROM sessions WHERE account_id=$1 FOR UPDATE",[c.caller.accountId])
    a=close()
    const mid=await waiter(pid,"%DELETE FROM sessions%")
    b=other()
    await waiter(mid,"%advisory_xact_lock_shared%")
   }else{
    await lockPairKeys(h,[c.caller.accountId,c.callee.accountId],"exclusive")
    b=other()
    const mid=await waiter(pid,"%advisory_xact_lock%")
    a=close()
    await waiter(mid,"%advisory_xact_lock(0, lock_seq)%")
   }
  }finally{await h.query("ROLLBACK");h.release()}
  const [closed,reply]=await Promise.all([a,b])
  const state=(await pool.query("SELECT state FROM calls WHERE id=$1",[c.id])).rows[0].state
  console.log({closingFirst,act,status:reply?.statusCode,state})
  expect(closed.statusCode).toBe(201)
  expect(state).toBe(!ringing?"ended":closingFirst?"cancelled":act==="accept"?"ended":"declined")
  const ends=()=>events.mock.calls.filter(([accounts,e])=>accounts.includes(c.callee.accountId)&&e.callId===c.id&&["call.cancelled","call.declined","call.ended"].includes(e.type)).length
  await expect.poll(ends).toBe(1)
  expect((await p.send("GET","/v1/calls/"+c.id,closed.json())).statusCode).toBe(404)
 },15000)
}
it("ring expires while replacement has the account key",async()=>{
 const c=await p.friendCall("ringing")
 const close=await p.closing(c.caller)
 const res=await p.whileHeld(db=>db.query("SELECT 1 FROM sessions WHERE account_id=$1 FOR UPDATE",[c.caller.accountId]),close,()=>p.ringOut(pool,c.id))
 expect(res.statusCode).toBe(201)
 expect((await pool.query("SELECT state FROM calls WHERE id=$1",[c.id])).rows[0].state).toBe("expired")
})
