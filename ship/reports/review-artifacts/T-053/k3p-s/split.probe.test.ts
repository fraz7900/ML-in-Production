import {it,expect} from 'vitest'
import {kit,decisionsOn} from './s/kit.js'
const pages=out=>out.join("\n").split("<clear>").slice(2)
const count=(s,t)=>s.split(t).length-1
const uncertain="It is not known whether it was closed."
const none="No code was made."
const lookup="Look the handle up again in Somebody lost their phone."
it.concurrent.each(["next","open","failure","unsure"])("785 %s",async mode=>{
 const k=await kit()
 try{
 const a=await k.people.person(), b=await k.people.person()
 const id=await k.rawReport(a.accountId,b.accountId,{text:"ALPHA",created_at:new Date(Date.now()-7200000)})
 for(let i=0;i<10;i++)await k.rawReport(a.accountId,(await k.people.person()).accountId,{text:"BETA"})
 let fails=0
 const pool={connect:async()=>{if(fails>0){fails--;throw Error("read failed")}return k.command.connect()}}
 const unsure=mode==="unsure", receipt=unsure?"It is not known whether it was done.":"Done.",failure="Only the report could not be shown."
 const tail=mode==="next"?["n","p","b","q"]:mode==="failure"?[async()=>{fails=1;return ""},"","1","b","q"]:["2","","b","b","q"]
 const p=pages(await k.stand(["1","1","p","preserve","","",...tail],{pool,act:{preserve:async(...args)=>{
 const r=await decisionsOn(k.command,"s1").preserve(...args)
 expect(r.answer).toBe("done")
 fails=unsure?2:1
 return unsure?{answer:"unsure"}:r
 }}}))
 console.log(mode,p.map(s=>s.split("\n").filter(x=>/Done\.|Only the report|not known whether|Open reports:|ALPHA|BETA/.test(x))))
 expect(p[1]).toContain("ALPHA")
 expect(p[2]).toContain("preserved")
 if(mode==="next")expect(p[5]).toContain("Page 2.")
 if(["open","unsure"].includes(mode))expect(p[5]).toContain("BETA")
 const times=mode==="failure"?5:3
 for(const s of p.slice(2,2+times))expect([count(s,receipt),count(s,failure)]).toEqual([1,1])
 for(const s of p.slice(2+times))expect([count(s,receipt),count(s,failure)]).toEqual([0,0])
 expect((await k.lines()).filter(x=>x.action==="open_report"&&x.report_id===id)).toHaveLength(1)
 }finally{await k.close()}
})
it.concurrent.each(["closed","active","suspended","gone","unreadable"])("780 %s",async mode=>{
 const k=await kit()
 try{
 const a=await k.people.person()
 let offline=false
 const pool={connect:async()=>{if(offline)throw Error("offline");return k.command.connect()}}
 const act={closeAccount:async id=>{
 const s=decisionsOn(k.command,"s1")
 if(mode==="closed")expect((await s.closeAccount(id)).answer).toBe("done")
 if(mode==="suspended")expect((await decisionsOn(k.command,"s2").suspend(id,"spam")).answer).toBe("done")
 if(mode==="gone"){await k.sql("DELETE FROM sessions WHERE account_id=$1",[id]);await k.sql("DELETE FROM accounts WHERE id=$1",[id])}
 offline=mode==="unreadable"
 return {answer:"unsure"}
 }}
 const p=pages(await k.stand(["4",a.handle,"close","","",async()=>{offline=true;return "1"},"2","",async()=>{offline=false;return "1"},"","b","q"],{act,pool}))
 console.log(mode,p.map(s=>[count(s,uncertain),count(s,none),count(s,lookup)]),p[0])
 expect(p).toHaveLength(9)
 expect(p[0]).toContain(mode==="gone"?"it was not there any more":mode==="unreadable"?"cannot be read":"person was "+mode)
 for(const s of p.slice(0,7))expect([count(s,uncertain),count(s,none),count(s,lookup),count(s,"Look again in a minute.")]).toEqual([1,1,1,1])
 for(const s of p.slice(1))expect(s).not.toMatch(/Right after that|What is true now/)
 for(const s of p.slice(7))expect([count(s,uncertain),count(s,none)]).toEqual([0,0])
 expect((await k.lines()).filter(x=>x.action==="invite")).toHaveLength(0)
 }finally{await k.close()}
})
it.concurrent.each(["closed","active","suspended","gone"])("780 follow lookup %s",async mode=>{
 const k=await kit()
 try{
 const a=await k.people.person(),s=decisionsOn(k.command,"s2")
 const tail=["closed","active"].includes(mode)?["cancel","q"]:["q"]
 const p=pages(await k.stand(["4",a.handle,"close","4",a.handle,...tail],{act:{closeAccount:async id=>{
 if(mode==="closed")await s.closeAccount(id)
 if(mode==="suspended")await s.suspend(id,"spam")
 if(mode==="gone"){await k.sql("DELETE FROM sessions WHERE account_id=$1",[id]);await k.sql("DELETE FROM accounts WHERE id=$1",[id])}
 return {answer:"unsure"}
 }}}))
 console.log(mode,p)
 expect(p.join(" ")).toContain(({closed:"Type code",active:"Type close",gone:"No account has that handle",suspended:"A lost phone cannot be closed this way"})[mode])
 expect([count(p[0],uncertain),count(p[0],none)]).toEqual([1,1])
 }finally{await k.close()}
})

it("780 committed but reply lost, follow advice",async()=>{
const k=await kit()
try{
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

 const p=pages(await k.stand(["4",a.handle,"close","4",a.handle,"cancel","q"],{pool}))
 expect(lost).toBe(true)
 expect((await k.row(a.accountId)).status).toBe("closed")
 expect((await k.lines()).filter(x=>x.action==="invite")).toHaveLength(0)
 expect(p[1]).toContain("Type code")
 for(const part of [uncertain,none,lookup,"Look again in a minute."])expect(p.map(s=>count(s,part))).toEqual([1,1,0])
 console.log("committed page",p[0],count(p[0],uncertain),count(p[0].toLowerCase(),"no code was made"))
 expect(count(p[0].toLowerCase(),"no code was made")).toBe(1)
}finally{await k.close()}
})
