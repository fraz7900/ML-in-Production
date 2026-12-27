import {randomUUID} from "node:crypto"
import {it,expect} from "vitest"
import {runMenu} from "@src/staff/menu.js"
import {readFixtures} from "@src/staff/test-read-fixtures.js"
import {decisionsOn} from "@src/staff/decisions.js"
const t=readFixtures()
it("receipts before and after lost-phone exits",async()=>{
 const me=await t.account(), active=await t.account(), suspended=await t.account(), banned=await t.account()
 const line=randomUUID(), prior=await t.account(line,"closed"), newer=await t.account(line), closed=await t.account(randomUUID(),"closed")
 const d=decisionsOn(t.pool,"s2")
 expect((await d.suspend(suspended.id,"spam")).answer).toBe("done")
 expect((await d.ban(banned.id,"rules")).answer).toBe("done")
 const cases=[
 ["own",me,"your own account"],["suspended",suspended,"account is suspended"],["banned",banned,"account is banned"],
 ["newer",prior,"newer living"],["failed",active,"could not be read",1],["before",active,"too narrow",1],
 ["lookup",active,"too narrow"],["after",active,"too narrow"],["cancel",active,"Nothing was done."],
 ["after",closed,"too narrow"],["cancel",closed,"Nothing was done."],["empty",{handle:""},"q leave",1],
 ["absent",{handle:"neverfound"},"No account has",1]]
 const copies=s=>s.split("A code was made.").length-1
 for(const via of ["3","4"])for(const [mode,a,expected,kept=0] of cases){
 let width=100,fail=false,page="",answered=0
 const pool={connect:()=>{if(fail)throw Error("offline");return t.pool.connect()}}
 const words=["3","no","new","",via,...via==="3"?["yes"]:[],...mode==="before"?[]:[a.handle],
 ...["after","cancel"].includes(mode)?[mode==="after"?(a===active?"close":"code"):"cancel"]:[],"","q"]
 const menus=[]
 await runMenu({pool,act:decisionsOn(pool,"s1"),reader:{staff:"s1",account:me.id},adultsOnly:false,retentionDays:30,invitationRequired:true,
 terminal:{width:()=>width,clear:()=>{page=""},print:lines=>{page+=lines.join("\n")+"\n"},ask:async p=>{
 const w=words.shift()
 if(w===undefined)throw Error(p)
 if(p==="> ")menus.push(page)
 if(menus.length===2){
 expect(copies(page)).toBe(1)
 if(mode==="before"&&(w==="4"||w==="yes"))width=19
 if(p.includes("exact handle")){if(mode==="lookup")width=19;fail=mode==="failed"}
 if(p.startsWith("Type close")||p.startsWith("Type code")){
 answered++
 expect(page).toContain(a.handle)
 if(mode==="after")width=19
 }
 }
 return w
 }}})
 console.log(via,mode,menus.map(copies),answered)
 expect(words).toHaveLength(0)
 expect(menus.map(copies)).toEqual([0,1,kept,kept])
 expect(menus[2]).toContain(expected)
 expect(answered).toBe(Number(["after","cancel"].includes(mode)))
 }
 const writes=(await t.lines()).filter(x=>x.action==="invite"||x.action==="close_account")
 expect(writes.filter(x=>x.action==="invite")).toHaveLength(2*cases.length)
 expect(writes.filter(x=>x.action==="close_account")).toHaveLength(0)
})
