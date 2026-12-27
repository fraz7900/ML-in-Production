import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { readFixtures } from "@src/staff/test-read-fixtures.js";
import { play, count, say, type Input } from "./kit.js";

describe("Astra K3s2",()=>{
 const t=readFixtures()
 const gone="Your account is gone. Nothing could be read. Start the command again."
 const unsure="It is not known whether it was done. Look again in a minute."
 const close=(id:string)=>t.sql("UPDATE reports SET opened_at=now(),closed_at=now(),closed_by='s2',outcome='no_breach',note='ok' WHERE id=$1",[id])
 const remove=(id:string)=>t.sql("DELETE FROM reports WHERE id=$1",[id])
 const retire=(id:string)=>t.sql("UPDATE accounts SET status='closed',closed_at=now() WHERE id=$1",[id])
 async function make(n=2){
   const line=randomUUID(), a=await t.account(line),b=await t.account()
   const ids:string[]=[]
   for(let i=0;i<n;i++)ids.push(await t.report(a,b,{text:"Item"+i,created_at:new Date(Date.now()-60000*(n-i))}))
   const log=async()=> (await t.lines()).filter(x=>['open_report','refused'].includes(x.action)).map(x=>(x.action==='refused'?'R':'O')+ids.indexOf(x.report_id))
   return {a,b,line,ids,log}
 }
 const matrix=[]
 for(const current of ["open","closed","deleted"])
 for(const first of ["other","none","failed"])
 for(const second of ["other","none","failed"])matrix.push({current,first,second})
 it.each(matrix)("current=$current pair=$first next=$second",async({current,first,second})=>{
   const {a,b,ids,log}=await make()
   let armed=false,n=0
   const pool={connect:async()=>{
     if(armed){
       n++
       if(n===1&&first==="failed")throw Error("pair")
       if(n===2){
         if(first==="other"&&current==="deleted")await remove(ids[0])
         if(second==="failed")throw Error("second")
         if(first==="other"){
           if(second==="none")await remove(ids[1])
         }else if(second==="other"){
           ids.push(await t.report(a,b,{text:"Item2"}))
         }
       }
     }
     return t.pool.connect()
   }} as any
   const inputs:Input[]=["1","1",async p=>{
     expect(p).toContain("m more reports (1)")
     if(current==="closed")await close(ids[0])
     if(current==="deleted"&&first!=="other")await remove(ids[0])
     if(first!=="other")await close(ids[1])
     armed=true
     return "m"
   },p=>{armed=false;inputs.push(...p.includes("Number to open")?["q"]:["b","q"]);return "b"}]
   const pages=await play(t,inputs,{pool})
   const s=pages[3], actions=await log()
   const actual=s.match(/Item\d/)?.[0]??"list"
   const expected=second==="failed"||current==="deleted"&&first!=="other"||first==="other"&&second==="none"?"list":
     first==="other"?"Item1":second==="other"?"Item2":"Item0"
   say([current,first,second].join("/"),{actual,expected,actions,n})
   expect(n).toBeGreaterThanOrEqual(2)
   expect(s.includes("No other open report.")&&s.includes("m more reports")).toBe(false)
   expect(actual).toBe(expected)
   expect(actions).toEqual(["O0",...expected==="Item1"?["O1"]:expected==="Item2"?["O2"]:[]])
   expect(count(s,"No other open report.")).toBe(expected==="Item0"?1:0)
 })
 const act={preserve:async()=>({answer:"unsure" as const})}
 it("decision after consecutive refusals and then on a different report",async()=>{
   const {a,log}=await make(3)
   const pages=await play(t,["1","1","yes","p","preserve","m","no","","m","no","","m","yes","m","no","","b","b","q"],{account:a.id,act})
   const shown=pages.map(s=>[s.match(/Item\d/)?.[0],count(s,unsure),count(s,"Not read.")])
   say("cross", {shown,actions:await log()})
   expect(await log()).toEqual(["O0","R1","R2","O1","R2"])
   expect([5,7,8,10,11].map(i=>shown[i][1])).toEqual([1,1,1,1,1])
   expect(shown.slice(13).every(x=>x[1]===0)).toBe(true)
   expect([7,10,15].map(i=>shown[i][2])).toEqual([1,1,1])
 })
 it("second decision replaces the first even after m",async()=>{
   const {a,log}=await make()
   const pages=await play(t,["1","1","yes","p","preserve","m","no","p","no","m","no","","b","b","q"],{account:a.id,act})
   expect(pages[5]).toContain(unsure)
   expect(pages.slice(9).join("")).not.toContain(unsure)
   expect([9,11,12,13,14].map(i=>count(pages[i],"Nothing was done."))).toEqual([1,1,1,0,0])
   expect(await log()).toEqual(["O0","R1","R1"])
 })
 it("three reports, repeated refusals then accept for two cycles",async()=>{
   const {a,log}=await make(3)
   const moves=["no","no","no","no","yes","yes","yes","yes","yes","yes"]
   await play(t,["1","1","yes",...moves.flatMap(x=>["m",x]),"b","b","q"],{account:a.id})
   expect(await log()).toEqual(["O0","R1","R2","R1","R2","O1","O2","O0","O1","O2","O0"])
 })
 it.each(["1","2"])("reader failure and recovery in %s beside code",async choice=>{
   const {a,line}=await make()
   let fail=false,hits=0
   const pool={connect:async()=>{if(fail){fail=false;hits++;throw Error("busy")}return t.pool.connect()}} as any
   const pages=await play(t,["3","no","new","",async()=>{await retire(a.id);return choice},"",()=>{fail=true;return ""},choice,"",async()=>{await t.account(line);return ""},"",choice,"","b","","q"],{account:a.id,pool})
   const last=pages.slice(5)
   say("recovery "+choice,last.map(s=>[count(s,gone),count(s,"A code was made.")]))
   expect(hits).toBe(1)
   expect(last.map(s=>count(s,gone))).toEqual([1,1,1,1,1,0,0,0,0,0,0])
   expect(last.map(s=>count(s,"A code was made."))).toEqual([1,1,1,1,1,1,1,1,0,0,0])
 })
 it.each(["report","list"])("recovery during refusal before %s",async where=>{
   const {a,line,log}=await make()
   let n=0,armed=false
   const pool={connect:async()=>{
     if(armed&&++n===(where==="report"?2:3))await t.account(line)
     return t.pool.connect()
   }} as any
   const pages=await play(t,["1","1","yes","p","preserve","m",async()=>{await retire(a.id);armed=true;return "no"},"",...where==="report"?["b"]:[],"b","q"],{pool,account:a.id,act})
   say("recovered "+where,{n,log:await log(),shown:pages.slice(7).map(s=>[count(s,gone),count(s,unsure)])})
   expect(n).toBeGreaterThanOrEqual(3)
   expect(pages[7]).toContain(where==="report"?"Item0":"Open reports:")
   expect(pages.slice(7).map(s=>count(s,gone))).toEqual(pages.slice(7).map(()=>0))
 })
})
