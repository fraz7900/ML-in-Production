import {it,expect} from "vitest"
import {kit} from "./s/kit.js"
import {decisionsOn} from "@src/staff/decisions.js"
import {kit as codes} from "./c/kit.js"
it.each(["empty","invite"])("lose real COMMIT reply %s",async which=>{
 const k=await kit()
 try{
 const a=await k.people.person(),b=await k.people.person()
 await k.sql("UPDATE accounts SET bio='test text' WHERE id=$1",[b.accountId])
 await k.report(a,b)
 let lost=false
 const pool={connect:async()=>{
  if(lost&&which==="invite")throw Error("offline")
  const c=await k.command.connect()
  let wrote=false
  return Object.create(c,{release:{value:(...args)=>c.release(...args)},query:{writable:true,value:async(q,...args)=>{
   const r=await c.query(q,...args)
   if(typeof q==="string"&&q.includes(which==="empty"?"UPDATE accounts SET bio":"INSERT INTO invitations"))wrote=true
   if(wrote&&q==="COMMIT"){
    lost=true
    if(which==="empty")await k.remove(b)
    throw Error("commit acknowledgement lost")
   }
   return r
  }}})
 }}
 const out=await k.stand(which==="empty"?["1","1","e","empty","b","b","q"]:["4",b.handle,"close","2","1","q"],{pool,act:{closeAccount:decisionsOn(k.command,"s1").closeAccount}})
 const rows=await k.decided()
 console.log({which,lost,rows,notices:out.filter(l=>/not known|not be read|Nothing was done/.test(l))})
 expect(lost).toBe(true)
 expect(rows).toContain(which==="empty"?"s1 empty_bio":"s1 invite")
 if(which==="empty")expect(out.join(" ")).not.toContain("Nothing was done.")
 else expect(out.slice(-4).join(" ")).toContain("not known")
 }finally{await k.close()}
})
it("handle re-used on same line and closed again before code",async()=>{
 const k=await codes()
 try{
 const act=decisionsOn(k.command,"s1")
 const a=await k.people.person()
 expect((await act.closeAccount(a.accountId)).answer).toBe("done")
 const first=await act.invite(a.accountId,14)
 expect(first.answer).toBe("done")
 let b
 const out=await k.stand(["4",a.handle,async()=>{
  b=await k.joined(first.code,a.handle)
  expect((await act.closeAccount(b.accountId)).answer).toBe("done")
  return "code"
 },"","q"])
 const linked=await k.sql("SELECT after_account_id=$1 AS newer FROM invitations",[b.accountId])
 console.log({linked,issued:!!k.codeOf(out),logs: (await k.lines()).map(r=>r.action)})
 expect(linked).toHaveLength(0)
 }finally{await k.close()}
})
