import {describe,it,expect} from "vitest";
import {readFixtures,ago} from "@src/staff/test-read-fixtures.js";
import {runMenu} from "@src/staff/menu.js";
import {decisionsOn} from "@src/staff/decisions.js";
import {inForce,listReports} from "@src/staff/read.js";
describe("S delta",()=>{
 const t=readFixtures(),staff={staff:"s1"};
 const other=()=>decisionsOn(t.pool,"s2");
 async function play(keys:any[],opts:any={}){
  const out:string[]=[];
  await runMenu({pool:t.pool,reader:staff,act:decisionsOn(t.pool,"s1"),retentionDays:30,adultsOnly:false,...opts,
   terminal:{width:()=>80,print:(lines:string[])=>out.push(...lines),clear:()=>out.push("---"),
   ask:async(p:string)=>{out.push(p);if(!keys.length)throw Error(p);const k=keys.shift();return typeof k==="string"?k:k(p)}}});
  return out.join("\n");
 }
 it("574 first suspension on empty first page",async()=>{
  const b=await t.account();let hits=0;
  const pool={connect:async()=>{const c=await t.pool.connect();
   return Object.create(c,{release:{value:(...args:any[])=>c.release(...args)},query:{value:async(q:string,...args:any[])=>{
    const v=await c.query(q,...args);
    if(q.includes("WITH barred AS")){hits++;expect((await other().suspend(b.id,"rules")).answer).toBe("done")}
    return v;
   }}})}};
  const page=await t.shown(inForce(pool,staff));
  console.log(page,hits,await t.lines());
  expect(hits).toBe(1);expect(page.list.length).toBe(page.total);
 });
 it("574 both page reads fail closed on failed commit",async()=>{
  await t.withFailingCommit(async()=>{for(const read of [inForce,listReports])expect(await read(t.pool,staff)).toEqual({answer:"not_shown"})});
  expect(await t.lines()).toEqual([]);
 });
 it.each([null,ago(1)])("576 pre-log bar, end %s",async until=>{
  const b=await t.account();await t.sql("UPDATE accounts SET status='suspended',suspended_until=$1 WHERE id=$2",[until,b.id]);
  const out=await play(["2","1","lift","b","q"]);expect(out).toContain("Done.");
  expect((await t.lines()).map(l=>l.action)).toEqual(["list","lift","list"]);
 });
 it("576 unrelated log on same account does not prevent lift",async()=>{
  const b=await t.account();await other().ban(b.id,"rules");
  await t.sql("UPDATE accounts SET bio='hello' WHERE id=$1",[b.id]);
  expect(await play(["2","1",async()=>{expect((await other().emptyBio(b.id,"hello")).answer).toBe("done");return "lift"},"b","q"])).toContain("Done.");
 });
 it("550 idle before empty",async()=>{
  const a=await t.account(),b=await t.account();await t.report(a,b);
  await t.sql("UPDATE accounts SET bio='hello' WHERE id=$1",[b.id]);
  const states=[];await play(["1","1","p","preserve","e",p=>{expect(p).toContain("Type empty");console.log(states);expect(states.at(-1)).toBe("idle");return "no"},"b","b","q"],{onDecision:s=>states.push(s)});
 });
 it("548 report change names both facts",async()=>{
  const a=await t.account(),b=await t.account(),id=await t.report(a,b);
  const out=await play(["1","1","c","1","Checked.",async()=>{expect((await other().preserve(id)).answer).toBe("done");return "close"},"b","b","q"]);
  const tail=out.split("It changed meanwhile.").at(-1).split("---")[0];console.log(tail);expect(tail).toContain("preserved");
 });
 it("571 close while report on screen before p",async()=>{
  const a=await t.account(),b=await t.account(),id=await t.report(a,b);
  const out=await play(["1","1",async()=>{expect((await other().close(id,"no_breach","Checked.")).answer).toBe("closed");return "p"},"preserve","b","b","q"]);
  console.log(out,await t.lines());
  expect((await t.lines()).map(l=>l.action)).not.toContain("preserve");
 });
 it("571 change before fresh confirmation",async()=>{
  const a=await t.account(),b=await t.account(),id=await t.report(a,b);
  const out=await play(["1","1","c","1",async()=>{expect((await other().preserve(id)).answer).toBe("done");return "Checked."},"close","b","b","q"]);
  console.log(out.split("One sentence").at(-1),await t.lines());
  expect((await t.lines()).map(l=>l.action)).not.toContain("close_report");
 });
});
