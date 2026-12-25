import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {setTimeout as wait} from "node:timers/promises";
import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts";
import {buildApp,createAppPool} from "../../projects/yaarian/services/backend/src/app.ts";
import {registrar,digest} from "../../projects/yaarian/services/backend/src/auth/replace.ts";
import {createInvitation} from "../../projects/yaarian/services/backend/src/auth/invitations.ts";
import {Delivery} from "../../projects/yaarian/services/backend/src/delivery.ts";
assert.equal(process.env.YAARIAN_TEST_DATABASE,"yaarian_astra_a1_test");
assert.equal(process.env.NODE_ENV,"test");
export {assert,randomUUID,wait,buildApp,createAppPool,registrar,digest,createInvitation,Delivery};
export async function until(check:()=>Promise<boolean>,label:string){
 for(let i=0;i<240;i++){if(await check())return;await wait(8);}
 throw Error("did not see "+label);
}
let serial=0;
export function handle(){return "aax_"+String.fromCharCode(...String(++serial).split("").map(n=>97+Number(n)))}
export const body=(installId:string)=>({installId,handle:handle(),clientVersion:"1.0.0",declaredAdult:true,acceptedTermsVersion:"2026-12-16"});
export const input=(installId:string,invitation:string)=>({installHash:digest(installId),handle:handle(),clientVersion:"1.0.0",termsVersion:"2026-12-16",invitation,closeAccount:undefined});
export async function run(fn:any){
 const suite=await isolatedDatabase();
 const pool=suite.pool;
 const config={...suite.config,INVITATION_REQUIRED:true};
 const app=buildApp({...suite,config});
 const query=async(sql:string,args:any[]=[])=>(await pool.query(sql,args)).rows;
 const victimName="a1_"+randomUUID();
 const victim=createAppPool(config.DATABASE_URL,1,victimName);
 const kill=async(pid:number)=>{
   const r=await query("SELECT pg_terminate_backend(pid, 1500) AS ok FROM pg_stat_activity WHERE pid=$1 AND datname=current_database() AND datname='yaarian_astra_a1_test' AND application_name=$2 AND usename=current_user",[pid,victimName]);
   assert.deepEqual(r,[{ok:true}]);
 };
 const services={pool,config,delivery:new Delivery(undefined)};
 const send=(phone:string,code?:string,extra={})=>app.inject({method:"POST",url:"/v1/accounts",payload:body(phone),headers:{...(code?{"invitation-code":code}:{}),...extra}});
 const del=(person:any)=>app.inject({method:"DELETE",url:"/v1/account",headers:{authorization:"Bearer "+person.sessionToken}});
 try{
   await app.ready();
   assert.equal((await query("SELECT current_database() AS db"))[0].db,"yaarian_astra_a1_test");
   await fn({suite,pool,config,app,services,query,victim,kill,send,del});
 }finally{await app.close();await victim.end();await suite.close();}
}
