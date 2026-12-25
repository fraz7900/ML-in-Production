// From projects/yaarian run timeout 20 node --import tsx ../../data/astra-a1/registration.mts
// In-process route + real transaction helpers. Simulated database replies, no SQL execution.
import assert from "node:assert/strict";
import Fastify from "../../projects/yaarian/node_modules/fastify/fastify.js";
import {registerAuth} from "../../projects/yaarian/services/backend/src/auth/routes.ts";
import {refuseOldApps} from "../../projects/yaarian/services/backend/src/client-version.ts";
import {s0Violations} from "../../projects/yaarian/services/backend/src/lock-sites.ts";
import {randomUUID} from 'node:crypto';
const app=Fastify();
let state:any, log:string[]=[];
const client={release(){}, async query(sql:string,args:any[]) {
  const q=sql.trim().replace(/\s+/g," ");
  if(q.startsWith("SELECT set_config")) return {rows:[]};
  log.push(q.split(" ").slice(0,3).join(" "));
  const answer = (value?:any)=>({rows:value?[value]:[]});
  if(q.includes("FROM accounts WHERE install_hash")) return answer(state.reads?state.reads.shift():state.old);
  if(q.startsWith("DELETE FROM invitations")) {
    if(state.timeout) throw Object.assign(new Error(),{code:"55P03"});
    return answer({good:state.good});
  }
  if(q.startsWith("SELECT pg_advisory_xact_lock(0, lock_seq")) return answer({});
  if(q.includes("bool_or")) return answer({used:state.used,recent:state.recent});
  if(q.includes("RETURNING line_id")) return answer({line_id:"line"});
  if(q.startsWith("SELECT clock_timestamp")) return answer({now:new Date()});
  if(q.includes("INSERT INTO accounts")) return answer(state.taken?null:{id:args[0]});
  if(q==="COMMIT" && state.lost) throw Object.assign(new Error("reply"),{code:"08006"});
  return answer();
}};
app.addHook("onRequest",refuseOldApps("1.0.0"));
app.setErrorHandler((e:any,req,res)=>res.code(e.status??500).send({error:e.code??"unknown"}));
registerAuth(app,{pool:{connect:async()=>client},rate:{check:async()=>{}},config:{INVITATION_REQUIRED:true,DISCOVERY_CURSOR_SECRET:"x".repeat(32)},delivery:{}} as any);
const old={id:"example",profile_set:true,status:"active"};
async function post(s:any,version="1.0.0",close?:string,code="7K3MQ9ZT0V1XB4HD"){
  state=s;log=[];
  return app.inject({method:"POST",url:"/v1/accounts",payload:{handle:"apple_xyz",installId:randomUUID(),clientVersion:"1.0.0",declaredAdult:true,acceptedTermsVersion:"2026-12-16"},
    headers:{"client-version":version,"invitation-code":code,...(close?{"close-account":close}:{})}});
}
const value=(await post({old,used:true,recent:1})).headers["existing-account"] as string;
assert.ok(value);
let count=0;
for (const version of ["0.1.0","1.0.0"]) for(const status of [null,"active","suspended","banned"])
for (const recent of [1,3]) for (const close of [undefined,value]) for(const taken of [false,true])
for(const code of ["","?", "7K3MQ9ZT0V1XB4HD"]) for(const good of [false,true]) {
 const r=await post({old:status&&{...old,status},used:true,recent,taken,good},version,close,code);
 const expected=version==="0.1.0"?"client_too_old":!status?code.length!==16||!good?"invitation_required":taken?"conflict":201:
 status!=="active"?"suspended":recent===3?"rate_limited":!close||taken?"conflict":201;
 assert.equal(r.statusCode===201?201:r.json().error,expected);
 assert.equal(!!r.headers["existing-account"],version==="1.0.0"&&status==="active"&&recent<3&&!close);
 if(status) assert.ok(!log.includes("DELETE FROM invitations"));
 if(version==="0.1.0") assert.equal(log.length,0);
 if(log.includes("DELETE FROM sessions")&&taken) assert.equal(log.at(-1),"ROLLBACK");
 count++;
}
console.log(count,"matrix cases passed");
assert.equal((await post({timeout:true})).statusCode,503);
assert.equal(log.at(-1),"ROLLBACK");
assert.equal((await post({good:true,lost:true})).statusCode,500);
assert.equal(log.at(-1),"COMMIT");
console.log("timeout and lost commit reply checked");
// Before slot, then under slot before and after taking the key, then on retry before and after failed claim and under key.
const next={...old,id:"next"};
const r=await post({reads:[old,old,null,null,next,next],good:false,used:true,recent:1});
console.log("slotted restart with expired row",r.statusCode,!!r.headers["existing-account"],log.slice(log.lastIndexOf("BEGIN")));
assert.equal(r.statusCode,409);
assert.equal(log.at(-1),"COMMIT");
assert.ok(log.lastIndexOf("DELETE FROM invitations")>log.lastIndexOf("BEGIN"));
await app.close();
for(const separator of [" ","\\n"]) {
 const src='export function action(db) { db.query("DELETE FROM'+separator+'invitations WHERE false"); }';
 console.log(JSON.stringify(separator),s0Violations(new Map([["staff/extra.ts",src]])).filter(x=>x.rule.startsWith("T-051")).length);
}
