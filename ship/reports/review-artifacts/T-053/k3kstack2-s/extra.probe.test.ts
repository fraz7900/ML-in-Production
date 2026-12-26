import {it,expect} from "vitest"
import {kit} from "./s/kit.js"
import {kit as codes} from "./c/kit.js"
import {decisionsOn} from "@src/staff/decisions.js"
it("Enter redraw after deletion",async()=>{
 const k=await kit()
 try{
 const a=await k.people.person(),b=await k.people.person()
 await k.sql("UPDATE accounts SET bio='current only sentinel' WHERE id=$1",[b.accountId])
 await k.report(a,b)
 await k.sql("UPDATE accounts SET bio='later private text' WHERE id=$1",[b.accountId])
 const out=await k.stand(["1","1",async()=>{await k.remove(b);return ""},"b","b","q"])
 const reports=out.join("\n").split("<clear>").filter(s=>s.includes("b back:")&&!s.includes("Number to open"))
 console.log(reports,await k.lines())
 expect(reports).toHaveLength(2)
 expect(reports[1]).not.toContain('later private text')
 }finally{await k.close()}
})
it("second reader returns and closes after our close before issue",async()=>{
 const k=await codes()
 try{
 const a=await k.people.person(),s1=decisionsOn(k.command,"s1"),s2=decisionsOn(k.command,"s2")
 const out=await k.stand(["4",a.handle,"close","q"],{act:{invite:async(...args)=>{
 const first=await s2.invite(a.accountId,14)
 expect(first.answer).toBe("done")
 const b=await k.joined(first.code,a.handle)
 expect((await s2.closeAccount(b.accountId)).answer).toBe("done")
 return s1.invite(...args)
 }}})
 console.log(out.slice(-4),await k.lines())
 expect(await k.sql("SELECT after_account_id FROM invitations")).toHaveLength(0)
 expect(out.join(" ")).not.toContain("Nothing was done.")
 }finally{await k.close()}
})
it("old handle with newer closed successor",async()=>{
 const k=await codes()
 try{
 const a=await k.people.person(),s1=decisionsOn(k.command,"s1")
 await s1.closeAccount(a.accountId)
 const first=await s1.invite(a.accountId,14)
 const b=await k.joined(first.code,"newname")
 await s1.closeAccount(b.accountId)
 const out=await k.stand(["4",a.handle,"code","4",a.handle,"code","q"])
 console.log(out)
 expect(await k.sql("SELECT after_account_id FROM invitations")).toHaveLength(0)
 }finally{await k.close()}
})
it("unknown plain then cancelled new then failed list",async()=>{
 const k=await codes()
 try{
 let down=false
 const pool={connect:async()=>{if(down)throw Error("offline");return k.command.connect()}}
 const out=await k.stand(["3","no","new","3","no","cancel","2","q"],{pool,act:{invite:async()=>{down=true;return {answer:"unsure"}}}})
 console.log(out.slice(-10))
 expect(out.slice(-4).join(" ")).toContain("not known")
 }finally{await k.close()}
})
