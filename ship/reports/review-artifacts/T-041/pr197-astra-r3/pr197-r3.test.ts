import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { isolatedDatabase } from "../projects/yaarian/services/backend/src/test-db.ts";
import { seedProfiles } from "../projects/yaarian/services/backend/src/seed.ts";
import { newOpaqueId, AccountId, CallId } from "../projects/yaarian/packages/shared/src/common.ts";

const dir = "projects/yaarian/services/backend/migrations/";
const prev = execFileSync("git", ["show","4e98401d:"+dir+"026_talk_requests.sql"],{encoding:"utf8"});
let db, pool;
beforeAll(async()=>{db=await isolatedDatabase();pool=db.pool},30000);
afterAll(async()=>{await db?.close()},30000);
const prose = "please meet me by the water";
const uppercase = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
const a=newOpaqueId("acct"), b=newOpaqueId("acct"), c=newOpaqueId("call");
const req=(x,y,key=randomUUID())=>["insert into talk_requests (id,kind,requester,recipient,language,prompt_id,status,idempotency_key,created_at,expires_at,closed_at) values ($1,'practice',$2,$3,'en','practice_short','accepted',$4,now(),now()+interval '1 minute',now()) returning id",[newOpaqueId("treq"),x,y,key]];
const attend=(x,z)=>["insert into call_attendance(call_id,account_id,room_sid,participant_sid,joined_at) values ($1,$2,'RM_X',$3,now())",[z,x,newOpaqueId("PA")]];
async function parents(q,accounts,calls){
  for(const x of accounts) await q("insert into accounts(id,handle,terms_version,declared_adult) values($1,$2,current_date,true)",[x,newOpaqueId("h")]);
  for(const z of calls) await q("insert into call_refs(id) values($1)",[z]);
}
it("4e98401d control stores sentences in all five references",async()=>{
 const client=await pool.connect(), q=client.query.bind(client);
 try{
  await q("begin");
  const schema="control_"+randomUUID().replaceAll("-","");
  await q("create schema "+schema);
  await q("set local search_path="+schema);
  for(const name of readdirSync(dir).sort().filter(n=>n.endsWith(".sql")&&n<"026"))await q(readFileSync(dir+name,"utf8"));
  await q(prev);
  await parents(q,[a,prose],[prose]);
  await q(...req(a,prose));await q(...req(prose,a));
  await q("insert into call_kind_restrictions values($1,'open',null)",[prose]);
  await q(...attend(prose,prose));
  expect((await q("select account_id,call_id from call_attendance")).rows).toEqual([{account_id:prose,call_id:prose}]);
 }finally{await q("rollback");client.release()}
},30000);
it("seed, server and both contract endpoints fit the five columns",async()=>{
 await seedProfiles(pool);
 const q=pool.query.bind(pool);
 const seed=(await q("select id from accounts")).rows.map(r=>r.id);
 expect(seed).toHaveLength(32);
 const bodies=["-_".repeat(11),"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"];
 const xs=[a,b,...bodies.map(s=>"acct_"+s)], zs=[c,...bodies.map(s=>"call_"+s)];
 await parents(q,xs,zs);
 for(const x of [...seed,...xs]){
  expect(AccountId.parse(x)).toBe(x);
  const y=x===a?b:a;
  await q(...req(x,y));await q(...req(y,x));
  await q("insert into call_kind_restrictions values($1,'practice',null)",[x]);
  for(const z of zs){expect(CallId.parse(z)).toBe(z);await q(...attend(x,z))}
 }
},30000);
it("421 and 422 reject manual parents on insert and update including upsert",async()=>{
 const q=pool.query.bind(pool);
 const reject=(statement,name,code="23514")=>expect(q(...statement)).rejects.toMatchObject({code,constraint:name});
 const r=(await q(...req(a,b))).rows[0].id;
 await q("insert into calls(id,kind,caller,callee,talk_request_id,state,created_at,accepted_at,planned_end_at,accept_session_digest) values($1,'practice',$2,$3,$4,'accepted',now(),now(),now()+interval '1 minute',repeat('a',64))",[newOpaqueId("call"),a,b,r]);
 for(const bad of [prose,"a".repeat(21),"b".repeat(65),"a".repeat(22)+"\n","a".repeat(22)+"\r\nplease call","a".repeat(22)+" ","a".repeat(22)+"é"]){
  const x=bad===prose?bad:"acct_"+bad,z=bad===prose?bad:"call_"+bad;
  await parents(q,[x],[z]);
  await reject(req(x,b),"talk_requests_requester_shape");
  await reject(req(a,x),"talk_requests_recipient_shape");
  await reject(["insert into call_kind_restrictions values($1,'practice',null)",[x]],"call_kind_restrictions_account_id_shape");
  await reject(["insert into call_kind_restrictions values($1,'practice',null) on conflict(account_id,kind) do update set account_id=$2",[a,x]],"call_kind_restrictions_account_id_shape");
  for(const [col,v] of [["account_id",x],["call_id",z]]){
   await reject(["update call_attendance set "+col+"=$1 where account_id=$2",[v,a]],"call_attendance_"+col+"_shape");
   await reject(attend(col==="account_id"?x:a,col==="call_id"?z:c),"call_attendance_"+col+"_shape");
  }
  for(const col of ["caller","callee"])await reject(["update calls set "+col+"=$1 where talk_request_id=$2",[x,r]],"calls_talk_request_binding_fkey","23503");
 }
},30000);
it("423 fixed uppercase v4 is refused, lowercase and all digits work",async()=>{
 await expect(pool.query(...req(a,b,uppercase))).rejects.toMatchObject({constraint:"talk_requests_key_shape"});
 await pool.query(...req(a,b,uppercase.toLowerCase()));
 await pool.query(...req(a,b,"00000000-0000-4000-8000-000000000000"));
});
