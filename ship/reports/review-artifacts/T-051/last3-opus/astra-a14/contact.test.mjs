import {test} from "node:test";
import assert from "node:assert/strict";
import {isIP} from "node:net";
import {Bio,ProfileUpdate,ProfileCard,bioProblem,tidyBio} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/packages/shared/dist/index.js";
const base={languages:["en"],interests:[]};
for(const s of ["192.0.2.1","2001:db8::1","test@[192.0.2.1]","test@[IPv6:2001:db8::1]","192.0.2.1/chat","0300₨123₨4567","0300﷼123﷼4567","0300$123$4567","test@example.org"]){
 test("reject "+s,()=>{
   if(s.includes("192."))assert.equal(isIP("192.0.2.1"),4);
   if(s.includes("db8"))assert.equal(isIP("2001:db8::1"),6);
   const bio=tidyBio(s);
   const allowed=ProfileUpdate.safeParse({...base,bio}).success;
   const readable=ProfileCard.safeParse({...base,bio,accountId:"acct_"+"A".repeat(22),handle:"quiet_owl"}).success;
   assert.deepEqual([bioProblem(bio),Bio.safeParse(bio).success,allowed,readable],["contact",false,false,true]);
 })
}
for(const zero of [0x116d0,0x116da]){
 test("years with zero U+"+zero.toString(16),()=>{
  const text=Array.from("2010-2015",x=>x==="-"?x:String.fromCodePoint(zero+Number(x))).join("");
  assert.equal(bioProblem(text),null)
 })
}
