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
it.each([true,false])("expiry sweep first %s",async first=>{
 const c=await p.friendCall("ringing"),close=await p.closing(c.callee)
 await expect.poll(()=>events.mock.calls.some(([,e])=>e.type==="call.ringing"&&e.call.id===c.id)).toBe(true)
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

import {registrar} from "../../projects/yaarian/services/backend/src/auth/replace.ts"
it("a wait inside the new last step stays within the shared budget and rolls back",async()=>{
 const c=await p.practiceCall()
 const hash=(await pool.query("SELECT install_hash FROM accounts WHERE id=$1",[c.caller.accountId])).rows[0].install_hash
 const h=await pool.connect()
 try{
 await h.query("BEGIN")
 await h.query("LOCK TABLE room_cleanup IN SHARE MODE")
 const start=performance.now()
 const request=registrar(svc())({installHash:hash,handle:"budget_test",clientVersion:"1.0.0",termsVersion:"2026-12-16"},new AbortController().signal,350).catch(e=>e)
 const pid=(await h.query("SELECT pg_backend_pid() pid")).rows[0].pid
 await expect.poll(async()=>(await pool.query("SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)) AND query ilike '%INSERT INTO room_cleanup%'",[pid])).rowCount,{timeout:300,interval:5}).toBe(1)
 const err=await request
 expect(err.status).toBe(503)
 expect(performance.now()-start).toBeLessThan(900)
 expect(await state(c.id)).toBe("accepted")
 }finally{await h.query("ROLLBACK");h.release()}
},10000)
