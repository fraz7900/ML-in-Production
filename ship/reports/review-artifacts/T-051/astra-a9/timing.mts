import {createReadiness} from "../../projects/yaarian/services/backend/src/ready.ts";
import {Revocations} from "../../projects/yaarian/services/backend/src/auth/revocations.ts";
import assert from "node:assert/strict";
let now=0, calls=0, inFlight=0;
const replies=[];
const ready=createReadiness({migrated:()=>true,postgres:async()=>{
  calls++; inFlight++;
  await Promise.resolve();
  now+=calls===1?1050:12;
  inFlight--;
},redis:async()=>{}},v=>replies.push(v),()=>now);
assert.deepEqual(await Promise.all([ready(),ready()]),[false,false]);
now+=999;
assert.equal(await ready(),false);
now++;
assert.equal(await ready(),true);
assert.deepEqual([calls,inFlight,replies],[2,0,[false,true]]);
console.log({calls,inFlight,replies});
for(const pause of [1,2]){
  let count=0,releases=0;
  const gate=Promise.withResolvers();
  const entered=Promise.withResolvers();
  const rev=new Revocations({connect:async()=>({query:async()=>{if(++count===pause){entered.resolve();await gate.promise;}},on:()=>{},release:()=>{releases++;}})},{channel:"another",heard:()=>{}});
  const outcomes=Array.from({length:3},()=>rev.listen().then(()=>200,e=>e.status));
  await entered.promise;
  const stopped=rev.close();
  gate.resolve();
  await stopped;
  const statuses=await Promise.all(outcomes);
  console.log({pause,count,releases,statuses});
  assert.deepEqual([releases,statuses],[1,[503,503,503]]);
}
