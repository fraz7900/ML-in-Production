import {it,expect} from "vitest"
import {kit} from "./s/kit.js"
import {decisionsOn} from "@src/staff/decisions.js"
import {readReport} from "@src/staff/report.js"
it("report redrawn after staff closing",async()=>{
 const k=await kit()
 try{
 const a=await k.people.person(),b=await k.people.person()
 const id=await k.report(a,b)
 const s2=decisionsOn(k.command,"s2")
 const out=await k.stand(["1","1",async()=>{expect(await s2.closeAccount(b.accountId)).toEqual({answer:"done"});return ""},"b","b","q"])
 const reports=out.join("\n").split("<clear>").filter(s=>s.includes("b back:")&&!s.includes("Number to open"))
 const now=await readReport(k.command,{staff:"s1"},id,{confirmed:true,logOpen:false})
 expect(now.view.reported.closedByStaff).toBe(true)
 console.log({reports,lines:await k.lines(),now:now.view.reported.status})
 expect(reports).toHaveLength(2)
 expect(reports[1]).not.toContain("Now: active")
 }finally{await k.close()}
})
it.each(["empty","changed","same"])("lose empty acknowledgement then %s",async mode=>{
 const k=await kit()
 try{
 const a=await k.people.person(),b=await k.people.person()
 await k.report(a,b)
 const put=text=>k.sql("UPDATE accounts SET bio=$2 WHERE id=$1",[b.accountId,text])
 await put("Visible marker")
 let lost=false
 const pool={connect:async()=>{
 const c=await k.command.connect();let wrote=false
 return Object.create(c,{release:{value:(...args)=>c.release(...args)},query:{writable:true,value:async(q,...args)=>{
 const r=await c.query(q,...args)
 if(typeof q==="string"&&q.includes("UPDATE accounts SET bio"))wrote=true
 if(wrote&&q==="COMMIT"){
 lost=true
 if(mode!=="empty")await put(mode==="same"?"Visible marker":"New bio")
 throw Error("commit reply lost")
 }
 return r
 }}})
 }}
 const out=await k.stand(["1","1","e","empty","b","b","q"],{pool})
 expect(lost).toBe(true)
 const rows=await k.lines()
 expect(rows.filter(x=>x.action==="empty_bio").length).toBe(1)
 expect(rows.filter(x=>x.action!=="empty_bio").every(x=>x.account_id===null)).toBe(true)
 console.log(mode,rows,out.filter(s=>/not known|Now the bio/.test(s)))
 expect(out.join(" ")).not.toContain("Nothing was done.")
 expect(out.join(" ")).toContain("not known")
 expect(out.join(" ")).toContain({empty:"is empty",changed:"has other text",same:"has the same text"}[mode])
 }finally{await k.close()}
})
