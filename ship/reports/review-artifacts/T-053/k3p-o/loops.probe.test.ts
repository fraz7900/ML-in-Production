import {it, expect, beforeEach, afterEach} from "vitest"
import {kit,decisionsOn} from "./s/kit.js"
import {kit as linkedKit} from "./c2/kit.js"
const pages=out=>out.join("\n").split("<clear>").filter(Boolean)
const count=(page,text)=>page.split(text).length-1
const sample=(name,p)=>console.log(name,p.map(s=>s.split("\n").filter(x=>/Done\.|Nothing was done|not known whether|no code|No code|could not|Not read|not there|still has|old account|Your account is gone|A code was made|Look the handle/.test(x))))
it.each(["living","barred"])("after close %s",async mode=>{
 const k=await linkedKit()
 try {
 const a=await k.people.person(), s1=decisionsOn(k.command,"s1"),s2=decisionsOn(k.command,"s2")
 const out=await k.stand(["4",a.handle,"close","","","q"],{act:{invite:async(...args)=>{
 const made=await s2.invite(a.accountId,14)
 expect(made.answer).toBe("done")
 const b=await k.joined(made.code)
 if(mode==="barred")expect((await s2.ban(b.accountId,"rules")).answer).toBe("done")
 const answer=await s1.invite(...args)
 expect(answer.answer).toBe(mode==="barred"?"barred":"still_living")
 return answer
 }}})
 const p=pages(out).slice(1)
 sample(mode,p)
 expect((await k.lines()).filter(x=>x.staff==="s1"&&x.action==="close_account")).toHaveLength(1)
 expect((await k.lines()).filter(x=>x.staff==="s1"&&x.action==="invite")).toHaveLength(0)
 expect(p.map(s=>count(s,"No code was made."))).toEqual([1,1,1])
 }finally{await k.close()}
})
it("reader returns",async()=>{
 const k=await linkedKit()
 try{
 const reader=await k.people.person(), s2=decisionsOn(k.command,"s2")
 const p=pages(await k.stand([async()=>{
 expect((await s2.closeAccount(reader.accountId)).answer).toBe("done")
 return "1"},async()=>{
 const made=await s2.invite(reader.accountId,14)
 expect(made.answer).toBe("done")
 await k.joined(made.code)
 return ""},"1","b","q"],{account:reader.accountId}))
 sample("reader",p)
 expect(p[3]).toContain("Open reports:")
 expect(p[2]).not.toContain("Your account is gone.")
 }finally{await k.close()}
})
let k
it("bio changes between refusal and first report redraw",async()=>{
 const a=await k.people.person(),b=await k.people.person()
 await k.report(a,b)
 const put=async bio=>expect((await k.people.send("PUT","/v1/me/profile",b,{languages:["en"],interests:["music"],bio})).statusCode).toBe(200)
 await put("Initial text")
 let n=0,editing=false
 const pool={connect:async()=>{
 if(editing&&++n===2)expect((await decisionsOn(k.command,"s2").emptyBio(b.accountId,"Changed text")).answer).toBe("done")
 return k.command.connect()
 }}
 const p=pages(await k.stand(["1","1",async()=>{await put("Changed text");editing=true;return "e"},"","b","b","q"],{pool}))
 expect(p[3]).toContain("Bio now: none.")
 expect(p[3]).not.toContain("Now the bio has other text.")
})
beforeEach(async()=>{k=await kit()})
afterEach(async()=>{await k.close()})
it("lost closing reply then failed reads",async()=>{
 const a=await k.people.person()
 let offline=false, lost=false
 const pool={connect:async()=>{
 if(offline)throw Error("offline")
 const c=await k.command.connect();let wrote=false
 return Object.create(c,{release:{value:c.release.bind(c)},query:{writable:true,value:async(q,...args)=>{
 const r=await c.query(q,...args)
 const sql=typeof q==="string"?q:q.text
 if(sql.includes("INSERT INTO account_erasures"))wrote=true
 if(wrote&&sql==="COMMIT"){lost=true;throw Error("reply lost")}
 return r
 }}})
 }}
 const p=pages(await k.stand(["4",a.handle,"close",async()=>{offline=true;return "2"},"1","","","q"],{pool})).slice(1)
 sample("lost",p)
 expect(lost).toBe(true)
 expect((await k.row(a.accountId)).status).toBe("closed")
 expect((await k.lines()).filter(x=>x.action==="invite")).toHaveLength(0)
 expect(p[0]).toContain("No code was made.")
 expect(p.every(s=>count(s,"It is not known whether it was closed.")===1)).toBe(true)
 expect(p.map(s=>/no code was made/i.test(s))).toEqual(p.map(()=>true))
})
it.each(["ok","fail once","always fail","fail on Enter","unsure"])("preserve %s",async mode=>{
 await k.empty()
 const a=await k.people.person(),b=await k.people.person(),id=await k.report(a,b)
 let failures=0
 const pool={connect:async()=>{if(failures>0){failures--;throw Error("offline")}return k.command.connect()}}
 const real=decisionsOn(k.command,"s1")
 const p=pages(await k.stand(["1","1","p","preserve",async()=>{if(mode==="fail on Enter")failures=1;return ""},"",...mode==="always fail"?[]:mode==="ok"?["b","b"]:["b"],"q"],{pool,act:{preserve:async(...args)=>{
 const answer=await real.preserve(...args)
 expect(answer.answer).toBe("done")
 failures=mode==="fail once"?1:mode==="unsure"?2:mode==="always fail"?5:0
 return mode==="unsure"?{answer:"unsure"}:answer
 }}})).slice(3,6)
 sample(mode,p)
 expect((await k.lines()).filter(x=>x.action==="open_report"&&x.report_id===id)).toHaveLength(1)
 expect(p.map(s=>count(s,mode==="unsure"?"It is not known whether":"Done."))).toEqual([1,1,1])
})
it("decline enter twice then open next and back",async()=>{
 await k.empty()
 const a=await k.people.person(),b=await k.people.person()
 const ids=[await k.rawReport(a.accountId,b.accountId,{text:"FirstMarker"}),await k.report(a,b)]
 const p=pages(await k.stand(["1","1","yes","m","no","","","m","yes","","b","b","q"],{account:a.accountId}))
 sample("decline",p)
 expect(p.slice(3,6).every(s=>s.includes("FirstMarker"))).toBe(true)
 expect(p.slice(3,6).map(s=>count(s,"Not read."))).toEqual([1,1,1])
 expect(p.slice(6).join(" ")).not.toContain("Not read.")
 expect((await k.lines()).filter(l=>l.action==="open_report"&&ids.includes(l.report_id)).map(l=>l.report_id)).toEqual(ids)
})
it("missing declined report while original stays",async()=>{
 await k.empty()
 const a=await k.people.person(),b=await k.people.person()
 const id=await k.rawReport(a.accountId,b.accountId),next=await k.report(a,b)
 const p=pages(await k.stand(["1","1","yes","m",async()=>{await k.sql("DELETE FROM reports WHERE id=$1",[next]);return "no"},"","","b","b","q"],{account:a.accountId}))
 sample("missing",p)
 expect((await k.lines()).filter(l=>l.action==="open_report"&&l.report_id===id)).toHaveLength(1)
 expect(p[4]).not.toContain("That report is not there any more.")
})
it("lift twice Enter then back, plain code survives failed list and bars",async()=>{
 await k.empty()
 const a=await k.people.person()
 await decisionsOn(k.command,"s2").ban(a.accountId,"rules")
 let offline=false
 const pool={connect:async()=>{if(offline)throw Error("offline");return k.command.connect()}}
 const p=pages(await k.stand(["2","1","lift","","","b","3","no","new","",async()=>{offline=true;return "1"},"2","","","q"],{pool}))
 sample("bars/plain",p)
 expect(p.slice(2,5).map(s=>count(s,"Done."))).toEqual([1,1,1])
 expect(p.slice(-5).map(s=>count(s,"A code was made."))).toEqual([1,1,1,1,1])
})
