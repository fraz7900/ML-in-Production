import assert from "node:assert/strict";
import {setTimeout as pause} from "node:timers/promises";
import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts";
import {startMustEnd, mustEndPasses} from "../../projects/yaarian/services/backend/src/calls/must-end.ts";
import {idleMedia} from "../../projects/yaarian/services/backend/src/pair-lock-harness.ts";
process.env.NODE_ENV="test";
const suite=await isolatedDatabase();
const {pool,config}=suite;
const services={pool,config,media:idleMedia};
async function seed(lo:number,hi:number){
 await pool.query(`INSERT INTO accounts (id,handle,terms_version,declared_adult)
 SELECT 'acct_'||md5(i::text), 'h'||i, current_date, true FROM generate_series($1::int*2,$2::int*2+1) i`,[lo,hi]);
 await pool.query(`INSERT INTO talk_requests (id,kind,requester,recipient,language,prompt_id,status,idempotency_key,created_at,expires_at,closed_at)
 SELECT 'treq_'||md5(i::text),'practice','acct_'||md5((i*2)::text),'acct_'||md5((i*2+1)::text),'en','practice_short','accepted',gen_random_uuid()::text,
 now()-interval '1 min',now()+interval '4 min',now()-interval '30 s' FROM generate_series($1::int,$2::int) i`,[lo,hi]);
 await pool.query(`INSERT INTO calls (id,kind,talk_request_id,caller,callee,state,created_at,accepted_at,planned_end_at,accept_session_digest,room_ready_at)
 SELECT replace(id,'treq_','call_'),kind,id,requester,recipient,'accepted',created_at,closed_at,now()+interval '29 min',repeat('a',64),now()
 FROM talk_requests WHERE NOT EXISTS(SELECT 1 FROM calls c WHERE c.talk_request_id=talk_requests.id)`);
}
const live=async()=>Number((await pool.query("SELECT count(*) FROM calls WHERE state='accepted'")).rows[0].count);
try {
 await pool.query("UPDATE call_kind_switches SET enabled=true WHERE kind='practice'");
 await seed(1,51);
 let failures=0;
 const timer=startMustEnd(services,()=>++failures);
 let remaining;
 try {
  await pool.query("UPDATE call_kind_switches SET enabled=false WHERE kind='practice'");
  const start=performance.now();
  for (const ms of [4000,7000,10000]) {
   await pause(Math.max(0,ms-(performance.now()-start)));
   const n=await live();
   console.log(Math.round(performance.now()-start),"ms, accepted",n,"failures",failures);
   remaining??=n;
  }
 } finally {await timer.close()}
 assert.equal(await live(),0);
 assert.equal((await pool.query("SELECT * FROM calls WHERE end_kind='staff'")).rowCount,51);
 await pool.query("DELETE FROM call_kind_switches WHERE kind='practice'");
 await seed(52,52);
 await mustEndPasses(services,new AbortController().signal)();
 assert.equal(await live(),0);
 console.log("missing switch ended practice");
 await pool.query("INSERT INTO call_kind_switches (kind,enabled) VALUES ('practice',true)");
 await seed(53,3052);
 await pool.query("ANALYZE accounts; ANALYZE calls");
 const t=performance.now();
 await mustEndPasses(services,new AbortController().signal)();
 console.log("healthy scan ms",performance.now()-t,"accepted",await live());
 assert.equal(await live(),3000);
 assert.equal(remaining,0,"all unlocked practice calls should end within about three seconds of switch-off");
} finally {await suite.close()}
