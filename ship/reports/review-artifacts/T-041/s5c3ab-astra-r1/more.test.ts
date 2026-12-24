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

import {retryRoomCleanup} from "../../projects/yaarian/services/backend/src/rooms/media.ts"
import {expireRingingCalls} from "../../projects/yaarian/services/backend/src/calls/routes.ts"
const state=async id=>(await pool.query("SELECT state FROM calls WHERE id=$1",[id])).rows[0].state
const svc=()=>({pool,media:idleMedia,delivery:new Delivery(),config:suite.config,warnRoomCleanup:()=>{}})
it("real repair owns the row when the account closes",async()=>{
 const c=await p.friendCall("accepted")
 const close=await p.closing(c.caller)
 await pool.query("INSERT INTO room_cleanup(call_id,stale_sid) VALUES ($1,'stale')",[c.id])
 const entered=Promise.withResolvers(),release=Promise.withResolvers()
 const repair=retryRoomCleanup({...svc(),media:{...idleMedia,probe:async()=>{entered.resolve();await release.promise;return null}}})
 try{
  await entered.promise
  expect((await close()).statusCode).toBe(201)
  expect(await state(c.id)).toBe("accepted")
 }finally{release.resolve();await repair}
 await mustEndPasses(svc(),new AbortController().signal)()
 expect(await state(c.id)).toBe("ended")
},15000)
it("two registrations queued on the same phone",async()=>{
 const c=await p.friendCall("accepted"),close=await p.closing(c.caller)
 const replies=await p.whileHeld(db=>db.query("SELECT 1 FROM sessions WHERE account_id=$1 FOR UPDATE",[c.caller.accountId]),()=>Promise.all([close(),close()]))
 expect(replies.map(r=>r.statusCode)).toEqual([201,201])
 expect(await state(c.id)).toBe("ended")
 await expect.poll(()=>events.mock.calls.filter(([a,e])=>a.includes(c.callee.accountId)&&e.callId===c.id&&e.type==="call.ended").length).toBe(1)
},15000)
it.each([true,false])("expiry sweep first %s",async first=>{
 const c=await p.friendCall("ringing"),close=await p.closing(c.callee)
 await p.ringOut(pool,c.id)
 const h=await pool.connect()
 try{
  await h.query("BEGIN")
  await h.query("LOCK TABLE room_cleanup IN SHARE MODE")
  const run=first?expireRingingCalls(svc()):close()
  const pid=(await h.query("SELECT pg_backend_pid() pid")).rows[0].pid
  const waiting=async()=>(await pool.query("SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)) AND query ilike '%INSERT INTO room_cleanup%'",[pid])).rowCount
  await expect.poll(waiting,{interval:5,timeout:1500}).toBe(1)
  const other=first?await close():await expireRingingCalls(svc())
  await h.query("COMMIT")
  const result=await run
  expect((first?other:result).statusCode).toBe(201)
  expect(await state(c.id)).toBe("expired")
  await expect.poll(()=>events.mock.calls.filter(([a,e])=>a.includes(c.caller.accountId)&&e.callId===c.id&&e.type==="call.expired").length).toBe(1)
 }finally{await h.query("ROLLBACK");h.release()}
},15000)
