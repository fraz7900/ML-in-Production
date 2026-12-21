import { randomUUID } from "node:crypto";
import { it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { PairLockScenario, tableLock, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase } from "./test-db.js";
let suite: Suite, s: PairLockScenario;
beforeAll(async () => { suite = await isolatedDatabase(); }, 15000);
afterAll(async () => { await suite.close(); });
beforeEach(() => { s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }); });
afterEach(async () => { await s.finish(); });
async function pair() {
  const [f,v] = await s.users(2);
  const id = await s.callEnabled(f!,v!);
  const friend = s.role("friend"), viewer = s.role("viewer"), holder = s.role("holder");
  const off = () => s.send(friend, "PUT", `/v1/friendships/${id}/call-consent`, f, {friendshipId:id,enabled:false});
  return {f:f!,v:v!,id,friend,viewer,holder,off};
}
it("legacy OFF has P exclusive and C shared at its write", async () => {
  const {f,v,friend,holder,off} = await pair();
  await s.hold(holder,[tableLock("consents")]);
  await s.park(friend,off,holder);
  const locks = await suite.pool.query(`WITH keys AS (SELECT min(lock_seq) lo, max(lock_seq) hi FROM accounts WHERE id = ANY($1))
    SELECT CASE WHEN objid::bigint=hi THEN 'P' ELSE 'C' END AS key, mode FROM pg_locks,keys
    WHERE pid = ANY($2) AND locktype='advisory' AND granted AND objsubid=2 AND classid::bigint=lo
    AND objid::bigint IN (hi,4294967296-hi) ORDER BY key`,[[f.accountId,v.accountId],await s.blockedBackends(friend,holder)]);
  expect(locks.rows).toEqual([{key:"C",mode:"ShareLock"},{key:"P",mode:"ExclusiveLock"}]);
},15000);
it("settings while legacy OFF waits on a live call without an account lock in the holder", async () => {
  const {id,v,friend,viewer,holder,off} = await pair();
  const created = await s.send(s.role("setup"),"POST","/v1/calls",v,{friendshipId:id});
  const callId=created.json().id;
  expect((await s.send(s.role("setup"),"GET",`/v1/calls/${callId}`,v)).statusCode).toBe(200);
  const held=await s.hold(holder,[["SELECT 1 FROM calls WHERE id=$1 FOR UPDATE",[callId]]]);
  const put=()=>s.send(viewer,"PUT","/v1/me/call-settings",v,{receiveCalls:false,quietHours:null});
  const request=s.start(off);
  await s.until("OFF parked or finished", async()=>request.done || (await s.blockedBackends(friend,holder)).length>0);
  const result=await s.observe(viewer,friend,put);
  await held.release();
  expect((await request.promise).statusCode).toBe(200);
  expect(result.kind).toBe("completed");
},15000);
it("H-2081c must reject a GET which only starts after F stops waiting", async () => {
  const {id,f,v,friend,viewer,holder} = await pair();
  const path=`/v3/friendships/${id}/call-consent`;
  const get=()=>s.send(viewer,"GET",path,v,undefined,{"consent-writer":randomUUID()});
  const idle=await get();
  expect(idle.statusCode).toBe(200);
  await s.hold(holder,[["SELECT 1 FROM consent_owners WHERE friendship_id=$1 AND account_id=$2 FOR UPDATE",[id,f.accountId]]]);
  const pending=await s.park(friend,()=>s.send(friend,"PUT",path,f,{friendshipId:id,enabled:false,writer:randomUUID(),op:randomUUID(),writeSeq:1,base:0,era:1}),holder);
  let started=false;
  const start=Date.now();
  const verdict=await s.observe(viewer,friend,async()=>{
    await s.until("F unblocked",async()=>!(await s.blockedBackends(friend)).length);
    started=true;
    return get();
  },async()=>Date.now()-start>500);
  const startedAtVerdict=started;
  expect(verdict).toMatchObject({kind:"completed",friendBlocked:1});
  if(verdict.kind==="completed"){
    const reply=await verdict.response;
    expect(reply.statusCode).toBe(200);
    const normalize=(r:typeof idle)=>({...r.json(),offer:{...r.json().offer,receipt:null}});
    expect(normalize(reply)).toEqual(normalize(idle));
  }
  expect((await pending.promise).statusCode).toBe(503);
  expect(startedAtVerdict).toBe(true);
},15000);
