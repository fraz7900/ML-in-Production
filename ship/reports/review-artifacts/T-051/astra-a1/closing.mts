// From projects/yaarian run timeout 20 node --import tsx ../../data/astra-a1/closing.mts
// Real transaction wrappers, no database. The single reused client records statements only.
import assert from "node:assert/strict";
import {transact, whileRunning, keyHolds, lockAccountForStatus} from "../../projects/yaarian/services/backend/src/db.ts";
import {transactWithin,hasLockBudget} from "../../projects/yaarian/services/backend/src/budget.ts";
import {closeAccount} from "../../projects/yaarian/services/backend/src/auth/close-account.ts";
import {change} from "../../projects/yaarian/services/backend/src/delivery.ts";
import {HttpError} from "../../projects/yaarian/services/backend/src/http.ts";
const log:string[]=[];
const client={release(){}, async query(sql:string){
 const q=sql.trim().replace(/\s+/g," ");
 if(!q.startsWith("SELECT set_config"))log.push(q.split(" ").slice(0,3).join(" "));
 return {rows:q.includes("pg_advisory_xact_lock")?[{}]:q.includes("RETURNING line_id")?[{line_id:"x"}]:[]};
}};
const pool:any={connect:async()=>client};
for(const budget of [undefined,5000]) {
 for(const commit of [false,true]){
   log.length=0;
   const err=new HttpError(409,"conflict",commit);
   await assert.rejects(change(pool,async (db,deliver)=>{
     const key=(await lockAccountForStatus(db,"a"))!;
     await closeAccount({db,deliver,services:{} as any},key,{onlyIf:"not-closed",heldCall:"skip",mark:"none",erase:"nothing",between:async()=>{throw err}});
   },budget),e=>e===err);
   console.log(budget,commit,log);
   assert.equal(log.at(-1),commit?"COMMIT":"ROLLBACK");
   assert.equal(log.at(-2),"UPDATE accounts SET");
 }
}
let kept:any;
for(let n=0;n<200;n++){
 const run=async(db:any)=>{
   assert.equal(hasLockBudget(Object.create(db)),n%2===1);
   assert.equal(hasLockBudget(client as any),false);
   if(kept)assert.equal(keyHolds(kept.key,db),false);
   const key=(await lockAccountForStatus(db,"a"))!;
   assert.equal(keyHolds(key,db),true);
   assert.equal(keyHolds({...key} as any,db),false);
   kept={db,key};
   if(n%3===0)throw new Error("stop");
 };
 try{if(n%2) await transactWithin(pool,5000,run);else await transact(pool,run)}catch(e:any){assert.equal(e.message,"stop")}
 assert.equal(keyHolds(kept.key,kept.db),false);
}
console.log("200 repeated leases, alternating wrappers and aborts OK");
log.length=0;
await whileRunning(kept.db,async db=>{
  console.log("prior key accepted in fresh mark with zero SQL",keyHolds(kept.key,db),log.length);
  assert.equal(keyHolds(kept.key,db),false,"transaction identity should not be renewable");
});
