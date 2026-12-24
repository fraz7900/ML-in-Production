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

it.each(["during first probe","during retry"])("sign-in ends %s, repair path",async when=>{
 const c=await p.friendCall("accepted")
 let probes=0;
 const lookup=probe
 probe=async id=>{
  probes++
  if(probes===(when==="during retry"?2:1))await pool.query("DELETE FROM sessions WHERE account_id=$1",[c.callee.accountId])
  return probes===1?null:lookup(id)
 }
 const reply=await p.send("POST","/v1/calls/"+c.id+"/token",c.callee)
 const row=(await pool.query("SELECT latest_token_exp_at, EXISTS(SELECT 1 FROM call_participants WHERE call_id=$1 AND account_id=$2) as mapped FROM calls WHERE id=$1",[c.id,c.callee.accountId])).rows[0]
 console.log({probes,status:reply.statusCode,...row})
 expect(reply.statusCode).toBe(401)
 expect(row.latest_token_exp_at).toBe(null)
 expect(row.mapped).toBe(false)
},20000)
