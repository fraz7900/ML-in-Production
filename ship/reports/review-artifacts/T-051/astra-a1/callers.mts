// From projects/yaarian run timeout 20 node --import tsx ../../data/astra-a1/callers.mts
// Scripted rows. Exercise the deletion route and the real lift on the same reused connection.
import assert from "node:assert/strict";
import Fastify from "../../projects/yaarian/node_modules/fastify/fastify.js";
import {registerAccountDeletion} from "../../projects/yaarian/services/backend/src/auth/delete-account.ts";
import {lift} from "../../projects/yaarian/services/backend/src/staff/decide.ts";
import {refuseOldApps} from "../../projects/yaarian/services/backend/src/client-version.ts";
import {newOpaqueId} from "../../projects/yaarian/packages/shared/src/index.ts";
const accountId=newOpaqueId("acct");
const app=Fastify();
let log:string[]=[],status="active",record=false,timeout=false;
const client={release(){}, async query(sql:string){
 const q=sql.trim().replace(/\s+/g," ");
 const one=(row?:any)=>({rows:row?[row]:[]});
 if(q.startsWith("SELECT set_config"))return one();
 if(q.includes("FROM sessions JOIN")) return one({status,accountId,tokenHash:"a",expiresAt:new Date(Date.now()+50000),checkedAt:new Date()});
 if(q.includes("pg_advisory_xact_lock")){log.push("key");return one({});}
 if(q.startsWith("DELETE FROM sessions"))log.push("sessions");
 if(q.startsWith("UPDATE accounts SET status = 'closed'")){log.push("close");return one({line_id:"one"});}
 if(q.startsWith("INSERT INTO account_erasures")){log.push("record");return one({dueAt:new Date()});}
 if(q.includes("UPDATE friend_requests"))log.push("friend");
 if(q.includes("UPDATE talk_requests"))log.push("talk");
 if(q.startsWith("SELECT * FROM calls")){
   assert.ok(!q.includes("SKIP LOCKED"));log.push("call");
   if(timeout)throw Object.assign(new Error(),{code:"55P03"});
 }
 if(q.startsWith("SELECT status, line_id"))return one({status});
 if(q.startsWith("SELECT 1 FROM account_erasures")) return one(record?{}:undefined);
 if(q.startsWith("UPDATE accounts SET status = $2"))log.push("activate");
 if(q.startsWith("INSERT INTO staff_log"))log.push("staff");
 if(q==="COMMIT"||q==="ROLLBACK")log.push(q);
 return one();
}};
const services:any={pool:{connect:async()=>client},rate:{check:async()=>{}},delivery:{}};
app.addHook("onRequest",refuseOldApps("2.0.0"));
app.setErrorHandler((e:any,req,res)=>res.code(e.status??500).send({error:e.code??"unknown"}));
registerAccountDeletion(app,services,services.pool);
for(status of ["active","suspended","banned"]){
 for(timeout of [true,false]){
   log=[];
   const r=await app.inject({method:"DELETE",url:"/v1/account",headers:{authorization:"Bearer yr1_"+"x".repeat(43)}});
   assert.equal(r.statusCode,timeout?503:200);
   assert.deepEqual(log,["ROLLBACK","key","sessions",...(status==="active"?["close"]:[]),"record","friend","talk","call",timeout?"ROLLBACK":"COMMIT"]);
 }
 if(status!=="active")for(record of [true,false]){
   log=[];
   assert.equal((await lift(services,"s1",accountId)).answer,"done");
   assert.deepEqual(log,["key",record?"close":"activate","staff","COMMIT"]);
 }
}
console.log("6 deletion orders, 4 lift orders passed");
await app.close();
