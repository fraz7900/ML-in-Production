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
 SELECT CASE id WHEN 'treq_'||md5('77') THEN 'call_'||repeat('0',32)
 WHEN 'treq_'||md5('78') THEN 'call_'||repeat('f',32)
 ELSE replace(id,'treq_','call_') END,kind,id,requester,recipient,'accepted',created_at,closed_at,now()+interval '29 min',repeat('a',64),now()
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
  for (const ms of [4000]) {
   await pause(Math.max(0,ms-(performance.now()-start)));
   const n=await live();
   console.log(Math.round(performance.now()-start),"ms, accepted",n,"failures",failures);
   remaining??=n;
  }
 } finally {await timer.close()}
 assert.equal(await live(),0);
 assert.equal((await pool.query("SELECT * FROM calls WHERE end_kind='staff'")).rowCount,51);
 assert.equal(remaining,0);
 // List 25 accepted calls, then add two more on opposite sides of the cursor before reading the next page.
 await seed(52,76);
 let lists=0;
 const watching={connect:()=>pool.connect(),async query(sql,args){
   const found=await pool.query(sql,args);
   if (++lists===1){
     assert.equal(found.rows.length,25);
     await seed(77,78);
   }
   return found;
 }};
 const next=mustEndPasses({...services,pool:watching},new AbortController().signal);
 await next();
 assert.equal(lists,2);
 const ids=(await pool.query("SELECT id FROM calls WHERE state='accepted'")).rows;
 console.log("After first pass",ids);
 assert.deepEqual(ids,[{id:"call_"+'0'.repeat(32)}]);
 await next();
 assert.equal(await live(),0);
 console.log("Lower id retried successfully");
 // Reject every checkout from the start of a full page, and fail the next list.
 await seed(79,104);
 let connects=0;
 lists=0;
 const down={async query(sql,args){ if(++lists>1) throw Error("list offline"); return pool.query(sql,args); },
 async connect(){connects++;throw Error("checkout offline")}};
 await assert.rejects(mustEndPasses({...services,pool:down}, new AbortController().signal)(), /list offline/);
 console.log({lists,connects});
 assert.deepEqual([lists,connects],[2,25]);
 await mustEndPasses(services,new AbortController().signal)();
 assert.equal(await live(),0);
} finally {await suite.close()}
