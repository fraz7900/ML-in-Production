import {it,expect} from "vitest"
import {kit} from "./s/kit.js"
import {decisionsOn} from "@src/staff/decisions.js"
async function run(fn){
 const k=await kit()
 try{
 const a=await k.people.person(),b=await k.people.person()
 const put=p=>k.sql("UPDATE accounts SET bio='equal text' WHERE id=$1",[p.accountId])
 await put(b);await k.report(a,b)
 await fn(k,a,b,put,decisionsOn(k.command,"s1"))
 }finally{await k.close()}
}
it("unknown empty followed by deletion",()=>run(async(k,a,b,put,act)=>{
 const out=await k.stand(["1","1","e","empty","b","b","q"],{act:{emptyBio:async(...args)=>{
  expect((await act.emptyBio(...args)).answer).toBe("done")
  await k.remove(b)
  return {answer:"unsure"}
 }}})
 console.log(out.slice(-22),await k.decided())
 expect(out.join(" ")).not.toContain("Nothing was done.")
}))
it("same bio replacement after word",()=>run(async(k,a,b,put)=>{
 const out=await k.stand(["1","1","e",async()=>{await put(await k.reinstall(b,"newname"));return "empty"},"b","b","q"])
 console.log(out.slice(-23),await k.decided())
 expect(out.join(" ")).not.toContain("has other text")
}))
it("staff closing identified",()=>run(async(k,a,b,put,act)=>{
 expect((await act.closeAccount(b.accountId)).answer).toBe("done")
 const out=await k.stand(["4",b.handle,"cancel","q"])
 console.log(out,await k.decided())
 expect(out.join(" ")).not.toContain("(by the person)")
}))
it("linked code unknown after closing survives failed list",()=>run(async(k,a,b,put,act)=>{
 let failed=false
 const pool={connect:async()=>{if(failed)throw Error("down");return k.command.connect()}}
 const out=await k.stand(["4",b.handle,"close","1","q"],{pool,act:{invite:async()=>{failed=true;return {answer:"unsure"}}}})
 console.log(out.slice(-10))
 expect(out.slice(-4).join(" ")).toContain("not known")
}))
it("a changed handle before the word on a closed account",()=>run(async(k,a,b,put,act)=>{
 expect((await act.closeAccount(b.accountId)).answer).toBe("done")
 const out=await k.stand(["4",b.handle,async()=>{await k.sql("UPDATE accounts SET handle='another' WHERE id=$1",[b.accountId]);return "code"},"","q"])
 console.log(await k.decided())
 expect(await k.decided()).not.toContain("s1 invite")
}))
