import {describe,it,expect} from "vitest";
import {kit} from "./kit.js";
import {decisionsOn} from "@src/staff/decisions.js";
import {readReport} from "@src/staff/report.js";
import {reportScreen} from "@src/staff/screens.js";
import {readFileSync, readdirSync} from "node:fs";
it("041 preserves existing rows and still rejects mixed ids and reasons",async()=>{
 const k=await kit();
 const c=await k.command.connect();
 try{
  const path=new URL("../../../../projects/yaarian/services/backend/migrations/",import.meta.url);
  await c.query("BEGIN");
  await c.query("CREATE SCHEMA b2old; SET LOCAL search_path=b2old");
  for(const name of readdirSync(path).sort().filter(x=>x<"041"&&x.endsWith(".sql")))await c.query(readFileSync(new URL(name,path),"utf8"));
  await c.query("INSERT INTO staff_log(staff,action) SELECT 's1','list' FROM generate_series(1,1000)");
  const inspect=async()=>(await c.query("SELECT * FROM staff_log ORDER BY n")).rows;
  const old=await inspect();
  await c.query(readFileSync(new URL("041_empty_bio_action.sql",path),"utf8"));
  expect(await inspect()).toEqual(old);
  const insert=(account,report,reason)=>c.query("INSERT INTO staff_log(staff,action,account_id,report_id,reason) VALUES ('s1','empty_bio',$1,$2,$3)",[account,report,reason]);
  const a="acct_"+"a".repeat(24),r="rpt_"+"b".repeat(24);
  await insert(a,null,null);
  for(const args of [[null,null,null],[a,r,null],[a,null,"rules"]]){
   await c.query("SAVEPOINT p");await expect(insert(...args)).rejects.toMatchObject({code:"23514"});await c.query("ROLLBACK TO p");
  }
  expect(await inspect()).toHaveLength(1001);
 }finally{await c.query("ROLLBACK");c.release();await k.close()}
});
async function run(work){
 const k=await kit();
 try{
  const a=await k.people.person(),b=await k.people.person();
  const put=async(who,text)=>k.sql("UPDATE accounts SET bio=$2 WHERE id=$1",[who.accountId,text]);
  await put(b,"CopyOnly");const id=await k.report(a,b);await put(b,"PresentOnly");
  await work(k,a,b,id,put);
 }finally{await k.close()}
}
it("deletion after standing and before loading present bio",()=>run(async(k,a,b,id)=>{
 let hits=0;
 const pool={connect:async()=>{const c=await k.command.connect();
  return Object.create(c,{release:{value:(...args)=>c.release(...args)},query:{value:async(q,...args)=>{
   if(q.includes("SELECT bio FROM accounts WHERE id")){hits++;await k.remove(b)}
   return c.query(q,...args);
  }}})}};
 const result=await readReport(pool,{staff:"s1"},id);
 expect(hits).toBe(1);expect(result.answer).toBe("shown");
 const text=reportScreen(result.view,80).join("\n");console.log(await k.row(b.accountId),text);
 expect(text).toContain("CopyOnly");expect(text).not.toContain("PresentOnly");
}));
it("deletion while reading before e",()=>run(async(k,a,b,id)=>{
 const lines=await k.stand(["1","1",async()=>{await k.remove(b);return "e"},"empty","b","b","q"]);
 const text=lines.join("\n").split("[e]").at(-1);
 console.log(text,await k.decided());expect(await k.decided()).toEqual([]);expect(text).not.toContain("PresentOnly");
}));
it("a replacement account with matching text after the question",()=>run(async(k,a,b,id,put)=>{
 let c;
 const lines=await k.stand(["1","1","e",async()=>{c=await k.reinstall(b,"newname");await put(c,"PresentOnly");return "empty"},"b","b","q"]);
 expect(c.accountId).not.toBe(b.accountId);
 const now=await k.sql("SELECT bio FROM accounts WHERE id=$1",[c.accountId]);
 console.log(lines.join("\n"),now,await k.lines());expect(now[0].bio).toBe("PresentOnly");
}));
it("two readers race, one act, copy unchanged, no content in log",()=>run(async(k,a,b,id)=>{
 const answers=await Promise.all(["s1","s2"].map(n=>decisionsOn(k.command,n).emptyBio(b.accountId,"PresentOnly")));
 expect(answers.map(x=>x.answer).sort()).toEqual(["already","done"]);
 expect(await k.sql("SELECT bio FROM reports WHERE id=$1",[id])).toEqual([{bio:"CopyOnly"}]);
 const rows=await k.sql("SELECT * FROM staff_log");
 expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({account_id:b.accountId,report_id:null,action:"empty_bio"});
 expect(JSON.stringify(rows)).not.toMatch(/CopyOnly|PresentOnly/);
}));
it("friend decline, yes, frames and narrow confirmation",()=>run(async(k,a,b,id,put)=>{
 const me=await k.people.person();await k.friends(me,b);
 const opts={account:me.accountId};
 const declined=await k.stand(["1","1","no","b","q"],opts);
 expect(declined.join("\n")).not.toMatch(/CopyOnly|PresentOnly/);
 await put(b,"hello\nDone.\n\u001b[2J");
 const accepted=await k.stand(["1","1","yes","e","no","b","b","q"],opts);
 expect(accepted).not.toContain("Done.");expect(accepted.join("\n")).not.toContain("\u001b");
 expect(accepted.filter(s=>s==="│ Done.").length).toBeGreaterThanOrEqual(2);
 const narrow=await k.stand(["1","1","yes","e","no","b","b","q"],{...opts,width:18});
 console.log(narrow);expect(narrow.join("\n")).not.toMatch(/CopyOnly|hello|Done\./);
}));
