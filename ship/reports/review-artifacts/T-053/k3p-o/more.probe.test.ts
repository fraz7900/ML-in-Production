import {it,expect} from 'vitest'
import {kit,decisionsOn} from './s/kit.js'
import {kit as linked} from './c2/kit.js'
import {newOpaqueId} from '@yaarian/shared'
it.concurrent("781 missing",async()=>{
 const k=await kit()
 try{
 const a=await k.people.person()
 const pages=(await k.stand(["4",a.handle,"close","","","q"],{act:{invite:async()=>({answer:"not_found"})}})).join("\n").split("<clear>").slice(2)
 expect(pages.length).toBe(3)
 for(const s of pages)for(const t of ["The old account is closed.","No code was made.","Look the handle up again."])expect(s.split(t)).toHaveLength(2)
 expect(pages[0]).toContain("not there any more")
 expect(pages[1]).not.toContain("not there any more")
 }finally{await k.close()}
})
it.concurrent("435 successor before first redraw",async()=>{
 const k=await linked()
 try{
 const a=await k.people.person(),b=await k.people.person(),s=decisionsOn(k.command,"s2")
 await k.sql("UPDATE accounts SET bio='Initial text' WHERE id=$1",[b.accountId])
 await k.sql("INSERT INTO reports(id,reporter,target,context,category,created_at,retain_until) VALUES($1,$2,$3,'profile','other',now(),now()+interval '30 days')",[newOpaqueId("rpt"),a.accountId,b.accountId])
 let n=-1,joined=false
 const pool={connect:async()=>{
 if(n>=0&&++n===2){
 const code=await s.invite(b.accountId,14)
 expect(code.answer).toBe("done")
 const successor=await k.joined(code.code)
 joined=await k.status(successor.accountId)==="active"
 }
 return k.command.connect()
 }}
 const p=(await k.stand(["1","1",async()=>{expect((await s.closeAccount(b.accountId)).answer).toBe("done");n=0;return "e"},"b","b","q"],{pool})).join("\n").split("<clear>")[4]
 console.log(p)
 expect(joined).toBe(true)
 expect(p).toContain("Now: active")
 expect(p).toContain("This person has a newer account.")
 expect(p).not.toContain("The person no longer has an account.")
 }finally{await k.close()}
})
it.concurrent("760 state read failed but report read works",async()=>{
 const k=await kit()
 try{
 const a=await k.people.person(),b=await k.people.person()
 await k.report(a,b)
 let once=false
 const pool={connect:async()=>{if(once){once=false;throw Error("offline")}return k.command.connect()}}
 const p=(await k.stand(["1","1","p","preserve","b","b","q"],{pool,act:{preserve:async id=>{
 expect((await decisionsOn(k.command,"s1").preserve(id)).answer).toBe("done")
 once=true;return {answer:"unsure"}
 }}})).join("\n").split("<clear>")[4]
 console.log(p)
 expect(p).toContain(", preserved")
 expect(p).not.toContain("What is true now cannot be read.")
 }finally{await k.close()}
})
