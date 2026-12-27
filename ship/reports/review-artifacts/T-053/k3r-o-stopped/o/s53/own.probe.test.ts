import {describe,it,expect} from "vitest";
import {readFixtures,ago} from "@src/staff/test-read-fixtures.js";
import {runMenu} from "@src/staff/menu.js";
import {decisionsOn} from "@src/staff/decisions.js";
describe("review S",()=>{
 const t=readFixtures();
 async function setup(n=1){
  const a=await t.account(),b=await t.account();
  for(let i=0;i<n;i++)await t.report(a,b,{created_at:ago(n-i),text:"entry"+i});
  return {a,b};
 }
 async function play(keys:any[],opts:any={},w=80){
  const out:string[]=[];
  await runMenu({pool:t.pool,reader:{staff:"s1"},act:decisionsOn(t.pool,"s1"),retentionDays:30,adultsOnly:false,...opts,
   terminal:{width:()=>w,print:(lines:string[])=>out.push(...lines),clear:()=>out.push("---"),
   ask:async(p:string)=>{out.push(p);if(!keys.length)throw Error(p);const k=keys.shift();return typeof k==="string"?k:k(p,(v:number)=>w=v)}}});
  return out.join("\n");
 }
 it.each(["done","unsure"])("573 retry with continued outage %s",async mode=>{
  await setup();
  let fail=false,hits=0;
  const pool={connect:async()=>{if(fail){hits++;throw Error("offline")}const c=await t.pool.connect();let write=false;
   return Object.create(c,{release:{value:(...args:any[])=>c.release(...args)},query:{value:async(q:string,...args:any[])=>{
    const v=await c.query(q,...args);if(q.includes("UPDATE accounts SET status"))write=true;
    if(write&&q==="COMMIT"){fail=true;if(mode==="unsure")throw Error("ack")};return v;
   }}})}};
  const out=await play(["1","1","x","1","ban","1","q"],{pool,act:decisionsOn(pool,"s1")});
  const screens=out.split("---").slice(-2);
  console.log(mode,hits,screens,await t.lines());
  expect(hits).toBeGreaterThanOrEqual(3);
  expect((await t.lines()).filter(l=>l.action==="ban")).toHaveLength(1);
  for(const s of screens)expect(s).toContain(mode==="done"?"Done.":"Look again in a minute.");
 });
 it("465 shrink while asked",async()=>{
  await setup();
  const out=await play(["1","1","s","1",(p,set)=>{expect(p).toContain("Type suspend");set(18);return "suspend"},"b","b","q"]);
  console.log(out.split("Type suspend").pop());expect((await t.lines()).map(l=>l.action)).not.toContain("suspend");
 });
 it("465 no offer on narrow in force",async()=>{
  const {b}=await setup();await decisionsOn(t.pool,"s2").ban(b.id,"rules");
  expect(await play(["2","b","q"],{},18)).not.toContain("to lift it");
 });
 it("556 arrival while on last",async()=>{
  const {a,b}=await setup(3);
  const out=await play(["1","1","m","m",async()=>{await t.report(a,b,{text:"entry3",created_at:new Date()});return "m"},"b","b","q"]);
  expect(out.match(/entry\d/g)).toEqual(["entry0","entry1","entry2","entry3"]);
 });
});
