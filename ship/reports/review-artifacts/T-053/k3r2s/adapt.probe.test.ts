import {describe,it,expect} from "vitest";
import {readFixtures,ago} from "@src/staff/test-read-fixtures.js";
import {runMenu} from "@src/staff/menu.js";
import {decisionsOn} from "@src/staff/decisions.js";
import {readReport} from "@src/staff/report.js";
import {inForce,listReports} from "@src/staff/read.js";
import {inForceScreen,listScreen} from "@src/staff/screens.js";

if(process.env.YAARIAN_TEST_DATABASE!=="yaarian_k3r2s_test")throw Error("wrong database");
describe("A5",()=>{
 const t=readFixtures();
 const staff={staff:"s1"};
 const other=()=>decisionsOn(t.pool,"s2");
 async function setup(){
  const a=await t.account(), b=await t.account(), id=await t.report(a,b,{text:"first",created_at:ago(4)});
  return {a,b,id};
 }
 const actions=async()=>(await t.lines()).map(l=>l.action).filter(a=>!["list","open_report"].includes(a));
 async function play(inputs:any[],options:any={}){
  const screen:string[]=[];
  await runMenu({pool:t.pool,reader:staff,act:decisionsOn(t.pool,"s1"),adultsOnly:false,retentionDays:30,...options,
   terminal:{width:()=>80,clear:()=>screen.push("---"),print:(lines:string[])=>screen.push(...lines),
    ask:async(prompt:string)=>{
     screen.push(prompt);
     if(!inputs.length)throw Error("unexpected question "+prompt);
     const x=inputs.shift();
     return typeof x==="function"?await x(prompt):x;
    }}});
  expect(inputs).toHaveLength(0);
  return screen.join("\n");
 }
 it("571 preserve carries closed as well as preserved",async()=>{
  const {id}=await setup();
  const text=await play(["1","1","p",async(prompt:string)=>{
   expect(prompt).toContain("Type preserve");
   expect(await other().close(id,"no_breach","Checked.")).toEqual({answer:"closed"});
   return "preserve";
  },"b","b","q"]);
  const row=await t.sql("SELECT preserved,closed_by,outcome FROM reports");
  console.log(571,row,await actions(),text.includes("Done."));
  expect.soft(row).toEqual([{preserved:false,closed_by:"s2",outcome:"no_breach"}]);
  expect.soft(await actions()).toEqual(["close_report"]);
  expect(text).toContain("changed meanwhile");
 });
 it("572 re-suspension after deletion must disclose the deletion",async()=>{
  const {b}=await setup();
  const text=await play(["1","1","s",async(prompt:string)=>{
   expect(prompt).toContain("Reason:");
   expect((await other().suspend(b.id,"review")).answer).toBe("done");
   await t.sql("INSERT INTO account_erasures(account_id,asked_at,due_at) VALUES ($1,now(),now()+interval '30 days')",[b.id]);
   return "3";
  },"suspend","b","b","q"]);
  const before=text.split("Type suspend")[0];
  const row=await t.sql("SELECT status_reason FROM accounts WHERE id=$1",[b.id]);
  console.log(572,before.includes("deleted"),row,await actions());
  if(row[0].status_reason==="spam")expect(before).toContain("deleted this account");
 });
 it.each(["done","unsure"])("573 keep %s after loss through both reads",async(mode)=>{
  const {b}=await setup();
  let hits=0,down=false,commits=0;
  const pool={connect:async()=>{
   if(down){hits++;throw Error("offline");}
   const c=await t.pool.connect();
   let wrote=false;
   return Object.create(c,{release:{value:(...args:any[])=>c.release(...args)},query:{value:async(q:string,...args:any[])=>{
    const v=await c.query(q,...args);
    if(q.includes("UPDATE accounts SET status"))wrote=true;
    if(wrote && q==="COMMIT"){
     commits++;down=true;
     if(mode==="unsure")throw Error("lost acknowledgement");
    }
    return v;
   }}});
  }};
  const states:string[]=[];
  const text=await play(["1","1","x","1","ban","q"],{pool,act:decisionsOn(pool,"s1"),onDecision:(s:string)=>states.push(s)});
  expect(commits).toBe(1);
  expect(states).toEqual(["idle","running",mode==="done"?"done":"not_known"]);
  expect(hits).toBeGreaterThanOrEqual(2);
  expect(await actions()).toEqual(["ban"]);
  expect((await t.sql("SELECT status FROM accounts WHERE id=$1",[b.id]))[0].status).toBe("banned");
  const last=text.split("Type ban").at(-1)!;
  console.log(573,mode,hits,last);
  expect(last).toContain(mode==="done"?"Done.":"Look again in a minute.");
 });
 // One other operation commits between the two real SQL statements. No result is rewritten.
 function afterStatement(part:string,change:()=>Promise<void>){
  let hits=0;
  return {hits:()=>hits,pool:{connect:async()=>{
   const c=await t.pool.connect();
   return Object.create(c,{release:{value: (...args:any[])=>c.release(...args)},query:{value:async(q:string,...args:any[])=>{
    const v=await c.query(q,...args);
    if(q.includes(part)&&hits++===0)await change();
    return v;
   }}});
  }}};
 }
 it("574 in force does not present an active account as suspended",async()=>{
  const {b}=await setup();
  expect((await other().suspend(b.id,"review")).answer).toBe("done");
  const hook=afterStatement("ORDER BY lower(handle)",async()=>{expect((await other().lift(b.id)).answer).toBe("done");});
  const view=await t.shown(inForce(hook.pool,staff));
  expect(hook.hits()).toBe(1);
  console.log(574,view.total,view.list.map(l=>l.status),inForceScreen(view,80).slice(0,2));
  expect(view.list.every(l=>["suspended","banned"].includes(l.status))).toBe(true);
 });
 it("574 open reports on one page agree with totals",async()=>{
  const {a,b}=await setup();
  const hook=afterStatement("FROM lines ORDER BY",async()=>{await t.report(a,b);});
  const view=await t.shown(listReports(hook.pool,staff));
  expect(hook.hits()).toBe(1);
  console.log(574,listScreen(view,30));
  expect(view.list[0].count).toBe(view.reports);
 });
 it("575 a close requires a visible sentence",async()=>{
  await setup();
  const text=await play(["1","1","c","1","\u200d","close","b","b","q"]);
  console.log(575,text.includes("Sentence:\n(no text)"),await actions());
  expect(await actions()).toEqual([]);
 });
 it("576 a fresh ban of the same kind after a lift",async()=>{
  const {b}=await setup();
  expect((await other().ban(b.id,"rules")).answer).toBe("done");
  await play(["2","1",async(prompt:string)=>{
   expect(prompt).toContain("Type lift");
   expect((await other().lift(b.id)).answer).toBe("done");
   expect((await other().ban(b.id,"rules")).answer).toBe("done");
   return "lift";
  },"b","q"]);
  console.log(576,await actions());
  expect(await actions()).toEqual(["ban","lift","ban"]);
 });
 it("577 new report in the pair after a new friendship should ask",async()=>{
  const {a,b}=await setup(), me=await t.account();
  const second=await t.report(a,b,{text:"second"});
  const text=await play(["1","1",async(prompt:string)=>{
   expect(prompt).toContain("m more");
   await t.friends(me,a);
   await t.sql("UPDATE friendships SET since=clock_timestamp()");
   expect((await readReport(t.pool,{staff:"s1",account:me.id},second)).answer).toBe("you_know_them");
   return "m";
  },"b","b","q"],{reader:{staff:"s1",account:me.id}});
  console.log(577,text.includes("│ second"),text.includes("Read it anyway"),(await t.lines()).map(l=>l.action));
  expect(text).toContain("Read it anyway");
 });
 it("control: stale ban after the word is requested is refused",async()=>{
  const {b}=await setup();
  const text=await play(["1","1","x","1",async()=>{
   expect((await other().suspend(b.id,"review")).answer).toBe("done");
   return "ban";
  },"b","b","q"]);
  expect(text).toContain("changed meanwhile");
  expect(await actions()).toEqual(["suspend"]);
 });
 it("control: opening log failure returns no view",async()=>{
  const {id}=await setup();let hit=0;
  await t.withFailingCommit(async()=>{expect(await readReport(t.pool,staff,id)).toEqual({answer:"not_shown"});hit++;});
  expect(hit).toBe(1);expect(await t.lines()).toEqual([]);
  expect(await t.sql("SELECT opened_at FROM reports")).toEqual([{opened_at:null}]);
 });
 it("control: cancellation before preservation and a repeated click write one decision together",async()=>{
  const {id}=await setup();
  const screen=await play(["1","1","p","no","p","preserve","b","b","q"]);
  expect(screen).toContain("Nothing was done.");
  expect(screen).toContain("Done.");
  expect((await other().preserve(id)).answer).toBe("already");
  expect(await actions()).toEqual(["preserve"]);
 });
 it("control: conflicting close gets a changed result",async()=>{
  const {id}=await setup();
  const screen=await play(["1","1","c","1","Checked.",async()=>{
   expect((await other().preserve(id)).answer).toBe("done");
   return "close";
  },"b","b","q"]);
  expect(screen).toContain("changed meanwhile");
  expect(await actions()).toEqual(["preserve"]);
 });
 it("control: a successful decision survives only one lost report read",async()=>{
  await setup();
  const real=decisionsOn(t.pool,"s1");
  let fail=false,hits=0;
  const pool={connect:async()=>{if(fail){fail=false;hits++;throw Error("offline");}return t.pool.connect();}};
  const screen=await play(["1","1","p","preserve","b","q"],{pool,act:{...real,preserve:async(...args:any[])=>{
   const v=await real.preserve(...args);
   fail=true;return v;
  }}});
  expect(hits).toBe(1);
  expect(await actions()).toEqual(["preserve"]);
  expect(screen).toContain("Done. Only the report could not be shown.");
 });
});
