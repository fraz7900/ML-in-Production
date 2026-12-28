import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {newOpaqueId} from '@yaarian/shared';
import {isolatedDatabase} from '@src/test-db.js';
import {buildApp,createAppPool} from '@src/app.js';
import {callPeople} from '@src/test-call-ends.js';
import {roomStub} from '@src/test-room-media.js';
import {RateLimiter} from '@src/limits.js';
import {readReport} from '@src/staff/report.js';
import {preserveReport,deleteExpiredReports} from '@src/safety/routes.js';
import {migrate} from '@src/db.js';
let s, app, p;
const logs=[], pushes=[];
const q=async(t,...a)=>(await s.pool.query(t,a)).rows;
beforeAll(async()=>{
 vi.spyOn(RateLimiter.prototype,"check").mockResolvedValue();
 s=await isolatedDatabase();
 app=buildApp({config:{...s.config,CALL_RING_TIMEOUT_SECONDS:120},pool:s.pool,redisPrefix:s.redisPrefix,media:roomStub().media,
 log:line=>logs.push(line),push:{standard:async(...a)=>{pushes.push(a)},voip:async(...a)=>{pushes.push(a)}}});
 p=callPeople(app,s.pool);
});
afterAll(async()=>{await app?.close();await s?.close();vi.restoreAllMocks()});
const send=(a,b,id)=>p.send("POST","/v1/reports",a,{context:"call",category:"other",targetAccountId:b.accountId,callId:id});
const report=async(a,b,id)=>{
 const before=pushes.length;
 const r=await send(a,b,id);
 expect([r.statusCode,r.body]).toEqual([204,""]);
 for(const [,payload] of pushes.slice(before))expect(JSON.stringify(payload)).not.toMatch(/report|call_kind|call_at|call_answered|call_caller/);
 return (await q("select id from reports where call_id=$1 and reporter=$2 order by created_at desc limit 1",id,a.accountId))[0].id;
};
async function shown(id){
 const r=await readReport(s.pool,{staff:"s1"},id);
 expect(r.answer).toBe("shown");
 return r.view.call;
}
const details=async id=>(await q("select kind,coalesce(accepted_at,created_at) at_time,accepted_at is not null answered,caller, state,coalesce(accepted_at,created_at)::text exact from calls where id=$1",id))[0];
const erase=async id=>{
 await q("delete from call_participants where call_id=$1",id);
 expect(await q("delete from calls where id=$1 returning id",id)).toEqual([{id}]);
};
const stored=async id=>(await q("select call_kind kind,call_at::text exact,call_answered answered,call_caller caller from reports where id=$1",id))[0];
async function practice(){
 const caller=await p.person(),callee=await p.person();
 await q("update call_kind_switches set enabled=true where kind='practice'");
 await q("update accounts set profile_set=true,languages='{en}',email_confirmed_at=now() where id in ($1,$2)",caller.accountId,callee.accountId);
 const ask=kind=>p.send("POST","/v1/talk-requests",caller,{kind,language:"en",promptId:"practice_short",to:callee.accountId,idempotencyKey:randomUUID()});
 const denied=await ask("open");
 console.log("open request",denied.statusCode,denied.body);
 expect(denied.statusCode).toBeGreaterThanOrEqual(400);
 const made=await ask("practice");
 expect(made.statusCode).toBe(201);
 const requestId=made.json().id;
 const yes=await p.send("POST","/v1/talk-requests/"+requestId+"/actions",callee,{requestId,action:"accept"});
 if(yes.statusCode!==200)console.log(yes.body,logs.slice(-5));
 expect(yes.statusCode).toBe(200);
 return {caller,callee,id:yes.json().id};
}
it.each(["friend","practice","open"])("%s both directions, multiple reports, staff before and after",async kind=>{
 const {caller:a,callee:b,id}=kind==="friend"?await p.friendCall("ringing"):kind==="practice"?await practice():await p.practiceCall({kind:"open",roomNonce:null,roomReadyAt:null,roomSid:null});
 const ids=[await report(a,b,id),await report(b,a,id),await report(a,b,id)];
 await preserveReport(s.pool,ids[0]);
 const check=async(f,copy)=>{
  console.log(kind,f.state,f.answered,f.exact,copy);
  expect(f.kind).toBe(kind);
  for(const [i,r] of ids.entries()){
   expect(await shown(r)).toEqual({kind,at:f.at_time,answered:f.answered,by:i===1?"reported":"reporter"});
   if(copy)expect(await stored(r)).toEqual({kind,exact:f.exact,answered:f.answered,caller:a.accountId});
  }
 };
 const first=await details(id);
 expect(first.answered).toBe(kind!=="friend");
 await check(first,true);
 if(kind==="friend"){
   expect((await p.action(b,id,"accept")).statusCode).toBe(200);
   const accepted=await details(id);
   expect(accepted.answered).toBe(true);
   await check(accepted,false);
 }
 if(kind==="open"){
   const action=await p.action(b,id,"end");
   console.log("open end action",action.statusCode);
   if(action.statusCode!==200)await q("update calls set state='ended',ended_at=now(),end_kind='hangup' where id=$1",id);
 }else expect((await p.action(b,id,"end")).statusCode).toBe(200);
 const final=await details(id);
 expect(final.state).toBe("ended");
 await check(final,false);
 if(kind==="friend"){
   expect((await (await p.closing(a))()).statusCode).toBe(201);
   expect((await p.send("DELETE","/v1/account",b)).statusCode).toBe(200);
   await check(final,false);
 }
 const rest=()=>q("select to_jsonb(r)-'{call_kind,call_at,call_answered,call_caller}'::text[] row from reports r where call_id=$1 order by id",id);
 const before=await rest();
 await erase(id);
 await check(final,true);
 expect(await rest()).toEqual(before);
 await q("update reports set retain_until=now()-interval '1 second' where call_id=$1 and not preserved",id);
 expect(await deleteExpiredReports(s.pool)).toBe(2);
 expect(await q("select id from reports where call_id=$1",id)).toEqual([{id:ids[0]}]);
 expect(logs.join(" ")).toContain("/v1/reports");
 expect(logs.join(" ")).not.toMatch(/call_kind|call_at|call_answered|call_caller/);
});
it("unauthorized pairs and a mismatched manual report",async()=>{
 const {caller:a,callee:b,id}=await p.friendCall("ringing"),c=await p.person();
 const missing=await send(a,c,newOpaqueId("call"));
 expect(missing.statusCode).toBe(404);
 for(const [x,y] of [[a,c],[c,a],[c,b],[b,c]]){
   const bad=await send(x,y,id);
   expect([bad.statusCode,bad.body]).toEqual([404,missing.body]);
 }
 expect(await q("select id from reports where call_id=$1",id)).toEqual([]);
 expect((await p.action(b,id,"decline")).statusCode).toBe(200);
 const good=await report(b,a,id);
 expect((await stored(good)).answered).toBe(false);
 const wrong=newOpaqueId("rpt");
 await q("insert into reports(id,reporter,target,context,category,call_id,created_at,retain_until) values($1,$2,$3,'call','other',$4,now(),now()+interval '30 days')",wrong,a.accountId,c.accountId,id);
 expect((await stored(wrong)).kind).toBeNull();
 console.log("mismatched before",await shown(wrong));
 await erase(id);
 console.log("mismatched after",await stored(wrong),await shown(wrong));
 expect((await stored(wrong)).kind).toBeNull();
});
it("uses the live row even when every copied field disagrees, then refreshes atomically",async()=>{
 const {caller:a,callee:b,id}=await p.friendCall("ringing");
 const r=await report(b,a,id);
 expect((await p.action(b,id,"decline")).statusCode).toBe(200);
 const live=await details(id);
 await q("update reports set call_kind='open',call_caller=reporter,call_answered=true,call_at='2002-01-01Z' where id=$1",r);
 const view={kind:"friend",answered:false,at:live.at_time,by:"reported"};
 expect(await shown(r)).toEqual(view);
 const db=await s.pool.connect();
 try{
   await db.query("begin");
   await db.query("delete from call_participants where call_id=$1",[id]);
   await db.query("delete from calls where id=$1",[id]);
   expect((await db.query("select call_kind from reports where id=$1",[r])).rows[0].call_kind).toBe("friend");
   const seen=await readReport(s.pool,{staff:"s1"},r,{logOpen:false});
   expect(seen.view.call).toEqual(view);
 }finally{await db.query("rollback");db.release()}
 expect((await stored(r)).kind).toBe("open");
 await erase(id);
 expect(await shown(r)).toEqual(view);
 expect((await stored(r)).exact).toBe(live.exact);
});
it("same account line, no call ID, and an ID without facts",async()=>{
 const {caller:a,callee:b,id}=await p.friendCall("ringing");
 expect((await p.action(b,id,"decline")).statusCode).toBe(200);
 const r=await report(b,a,id);
 const fresh=newOpaqueId("rpt"),unknown=newOpaqueId("rpt"),missing=newOpaqueId("call");
 await q("insert into call_refs(id) values($1)",missing);
 await q("insert into reports(id,reporter,target,context,category,call_id,created_at,retain_until) values($1,$3,$4,'profile','other',null,now(),now()+interval '30 days'),($2,$3,$4,'call','other',$5,now(),now()+interval '30 days')",fresh,unknown,b.accountId,a.accountId,missing);
 expect(await shown(fresh)).toBeNull();
 expect(await shown(unknown)).toBe("not_stored");
 expect((await p.send("DELETE","/v1/account",a)).statusCode).toBe(200);
 await q("update accounts set line_id=(select line_id from accounts where id=$1) where id=$2",a.accountId,b.accountId);
 const v=await shown(r);
 console.log("same-line view",v);
 await erase(id);
 expect(await shown(r)).toEqual(v);
 expect((await stored(r)).caller).toBe(a.accountId);
});
it("non-ISO connection dates before inserting a report",async()=>{
 const url=new URL(s.config.DATABASE_URL);
 url.searchParams.set("options",url.searchParams.get("options")+" -c TimeZone=Asia/Kolkata -c DateStyle=SQL");
 const pool=createAppPool(url.href);
 const odd=buildApp({config:s.config,pool,redisPrefix:s.redisPrefix+"odd",media:roomStub().media});
 try{
  const result=await odd.inject({method:"POST",url:"/v1/accounts",payload:{installId:randomUUID(),handle:"oddstyle",clientVersion:"1.0.0",acceptedTermsVersion:"2026-12-16",declaredAdult:true}});
  console.log("non-ISO registration",result.statusCode);
  expect((await pool.query("select clock_timestamp() as t")).rows[0].t).not.toBeInstanceOf(Date);
 }finally{await odd.close();await pool.end()}
});
it("timestamp round trip",async()=>{
 const db=await s.pool.connect();
 try{
 await db.query("BEGIN");
 for(const style of ["ISO, MDY","SQL, DMY","German","Postgres, MDY"]){
  for(const zone of ["UTC","Asia/Kathmandu","America/New_York","Australia/Lord_Howe","Asia/Kolkata"]){
   await db.query("select set_config('DateStyle',$1,true),set_config('TimeZone',$2,true)",[style,zone]);
   const at="2026-11-01T05:31:22.654321Z";
   const row=(await db.query("select $1::timestamptz::text stamp,$1::timestamptz js",[at])).rows[0];
   await db.query("SAVEPOINT probe");
   let exact;
   try{exact=(await db.query("select $1::timestamptz=$2::timestamptz ok",[row.stamp,at])).rows[0].ok}
   catch(e){exact=e.code;await db.query("rollback to probe")}
   console.log(style,zone,exact,row.js instanceof Date);
   if(style.startsWith("ISO"))expect(exact).toBe(true);
  }
 }
 }finally{await db.query("ROLLBACK");db.release()}
});
it("043 populated reports, calls writer, old report waiting, no rewrite",async()=>{
 const file="043_report_call_facts.sql";
 const raw=await readFile(new URL("../../projects/yaarian/services/backend/migrations/043_report_call_facts.sql",import.meta.url),"utf8");
 const {caller,callee,id,friendshipId}=await p.friendCall("ringing");
 await q("DROP TRIGGER calls_keep_reported_facts ON calls; DROP FUNCTION keep_reported_call_facts; DROP INDEX reports_call_id; ALTER TABLE reports DROP COLUMN call_kind,DROP COLUMN call_at,DROP COLUMN call_answered,DROP COLUMN call_caller; DELETE FROM schema_migrations WHERE filename='043_report_call_facts.sql'");
 const db=await s.pool.connect(),writer=await s.pool.connect(),old=await s.pool.connect();
 const insert="INSERT INTO reports(id,reporter,target,context,category,call_id,created_at,retain_until) VALUES($1,$2,$3,'call','other',$4,now(),now()+interval '30 days')";
 const first=newOpaqueId("rpt"),second=newOpaqueId("rpt");
 const args=[caller.accountId,callee.accountId,id];
 const pid=async c=>(await c.query("select pg_backend_pid() pid")).rows[0].pid;
 const blocked=async(a,b)=>(await q("select $1=any(pg_blocking_pids($2)) as waits",a,b))[0].waits;
 try{
  const mpid=await pid(db),wpid=await pid(writer),opid=await pid(old);
  await db.query("BEGIN");
  await db.query("set local statement_timeout='60s'");
  for(let n=0;n<200000;n+=10000){
    await db.query("insert into calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at) select 'call_m'||i,$1,$2,$3,'ended',now(),now() from generate_series($4::int+1,$4::int+10000)i",[friendshipId,caller.accountId,callee.accountId,n]);
    await db.query("insert into reports(id,reporter,target,context,category,call_id,created_at,retain_until) select 'rpt_m'||i,$1,$2,'call','other','call_m'||i,now(),now()+interval '30 days' from generate_series($3::int+1,$3::int+10000)i",[caller.accountId,callee.accountId,n]);
  }
  await db.query(insert,[first,...args]);
  await db.query("COMMIT");
  const locks=async()=> (await db.query("select relation::regclass::text as rel,mode from pg_locks where pid=pg_backend_pid() and relation in ('reports'::regclass,'calls'::regclass) order by 1,2")).rows;
  const heap=async()=> (await db.query("select pg_relation_filenode('reports') n")).rows[0].n;
  const original=await heap();
  const parts=raw.split(/(?=^CREATE (?:INDEX|FUNCTION|TRIGGER) )/m);
  expect(parts).toHaveLength(4);
  await db.query("BEGIN");
  for(const sql of parts){
   const start=performance.now();
   await db.query(sql);
   console.log("043",sql.match(/ALTER TABLE reports|CREATE [A-Z]+/)?.[0],Math.round(performance.now()-start),await locks());
   expect(await heap()).toBe(original);
  }
  await db.query("rollback");
  await writer.query("begin");
  await writer.query("update calls set accepted_at=now() where id=$1 and state='ended'",["call_m1"]);
  await old.query("begin");
  await old.query("select 1 from calls where id=$1", [id]);
  await db.query("begin");
  const moving=db.query(raw);
  await expect.poll(()=>blocked(wpid,mpid),{timeout:5000}).toBe(true);
  const waiting=old.query(insert,[second,...args]);
  await expect.poll(()=>blocked(mpid,opid)).toBe(true);
  await writer.query("commit");
  await moving;
  await db.query("insert into schema_migrations(filename) values($1)",[file]);
  await db.query("commit");
  await waiting;
  await old.query("commit");
  console.log("old report queued behind 043 which waited on writer");
  expect((await q("select count(*)::int n from reports where call_kind is not null"))[0].n).toBe(0);
  expect((await q("select convalidated from pg_constraint where conrelid='reports'::regclass and conname='reports_call_facts_check'"))[0].convalidated).toBe(true);
  for(const r of [first,second]) expect((await shown(r)).answered).toBe(false);
  expect((await p.action(callee,id,"accept")).statusCode).toBe(200);
  expect((await p.action(callee,id,"end")).statusCode).toBe(200);
  const live=await details(id);
  for(const r of [first,second]) expect((await shown(r)).answered).toBe(true);
  await erase(id);
  for(const r of [first,second]){
    expect((await shown(r)).answered).toBe(true);
    expect((await stored(r)).exact).toBe(live.exact);
  }
 }finally{
  for(const c of [writer,db,old]){await c.query("rollback");c.release()}
 }
});
