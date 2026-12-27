import {it,expect} from "vitest"
import {kit,decisionsOn} from "./s/kit.js"
it.each(["edited","lost reply"])("320 after Enter %s",async mode=>{
 const k=await kit()
 try{
 const a=await k.people.person(),b=await k.people.person()
 const put=async bio=>expect((await k.people.send("PUT","/v1/me/profile",b,{languages:["en"],interests:["music"],bio})).statusCode).toBe(200)
 await k.report(a,b)
 await put("First text")
 let lost=false
 const pool={connect:async()=>{
 const c=await k.command.connect();let wrote=false
 return Object.create(c,{release:{value:(...args)=>c.release(...args)},query:{writable:true,value:async(q,...args)=>{
 const r=await c.query(q,...args)
 if(typeof q==="string"&&q.includes("UPDATE accounts SET bio"))wrote=true
 if(wrote&&q==="COMMIT"){lost=true;await put("Other text");throw Error("commit reply lost")}
 return r
 }}})
 }}
 const edit=mode==="edited"
 const out=await k.stand(["1","1",...edit?[async()=>{await put("Other text");return "e"}]:["e","empty"],async()=>{
 expect((await decisionsOn(k.command,"s2").emptyBio(b.accountId,"Other text")).answer).toBe("done")
 return ""
 },"b","b","q"],edit?{}:{pool})
 expect(lost).toBe(!edit)
 const lines=await k.lines()
 expect(lines.filter(l=>l.action==="open_report")).toHaveLength(1)
 const reports=out.join("\n").split("<clear>").filter(s=>s.includes("Now:"))
 console.log(mode,reports.slice(-2),lines)
 expect(reports[1]).toContain("Now the bio has other text.")
 expect(reports[2]).toContain("Bio now: none.")
 if(!edit)expect(reports[2]).toContain("not known")
 expect(reports[2]).not.toContain("Now the bio has other text.")
 }finally{await k.close()}
})
