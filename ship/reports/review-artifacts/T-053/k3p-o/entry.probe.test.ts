import {it,expect} from 'vitest'
import {kit,decisionsOn} from './s/kit.js'
import {runMenu} from '@src/staff/menu.js'
it("entry matrix",async()=>{
 const k=await kit()
 try{
 const me=await k.people.person(), other=await k.people.person()
 for(const via of [["4"],["3","yes"]])for(const mode of ["normal","empty","absent","failed","own","narrow","shrink","change"]){
 let w=90,fail=false
 const pool={connect:async()=>{if(fail)throw Error("offline");return k.command.connect()}}
 const answers=["3","no","new","",...via,...mode==="narrow"?[]:[mode==="own"?me.handle:mode==="empty"?"":mode==="absent"?"unknownnn":other.handle],...["normal","change"].includes(mode)?["cancel"]:[],"q"]
 const pages=[]
 await runMenu({pool,reader:{staff:"s1",account:me.accountId},retentionDays:30,adultsOnly:false,act:decisionsOn(pool,"s1"),terminal:{
 width:()=>w,clear:()=>pages.push([]), print:lines=>pages.at(-1).push(...lines),ask:async p=>{
 const a=answers.shift()
 if(a===undefined)throw Error(p)
 if(a==="4"||a==="yes")w=mode==="narrow"?18:90
 if(p.startsWith("Type the exact")){fail=mode==="failed";w=mode==="shrink"?18:mode==="change"?42:90}
 pages.at(-1).push(p)
 return a
 }}})
 expect(answers).toHaveLength(0)
 const screens=pages.map(p=>p.join(" ")).filter(s=>s.includes("q leave")).slice(1)
 const counts=screens.map(s=>s.split("A code was made.").length-1)
 console.log(via,mode,counts)
 expect(counts).toEqual([1,["own","normal","change","shrink"].includes(mode)?0:1])
 expect(pages.map(p=>p.join(" ")).slice(-3).join(" ")).toContain(({own:"your own account",absent:"No account has",failed:"could not be read",empty:"exact handle",normal:"Type close",change:"Type close",narrow:"too narrow",shrink:"too narrow"})[mode])
 }
 }finally{await k.close()}
})
