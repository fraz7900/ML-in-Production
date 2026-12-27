import {it,expect} from 'vitest'
import {kit} from './c2/kit.js'
import {decisionsOn} from '@src/staff/decisions.js'
it.concurrent.each(["before","own","own fail"])("761 interrupt %s",async mode=>{
 const k=await kit()
 try{
 const me=await k.people.person(),other=await k.people.person(),act=decisionsOn(k.command,"s2")
 for(const a of [me,other])expect((await act.ban(a.accountId,"rules")).answer).toBe("done")
 const rows=await k.sql("SELECT id FROM accounts WHERE status='banned' ORDER BY lower(handle),id")
 const idx=String(1+rows.findIndex(x=>x.id===other.accountId))
 let failed=false
 const pool={connect:async()=>{if(failed)throw Error("offline");return k.command.connect()}}
 const states=[]
 const out=await k.stand(["2",idx,"lift",...mode==="before"?["b","q"]:[async()=>{failed=mode==="own fail";return "1"},"",...mode==="own"?["b"]:[],"q"]],{pool,account:me.accountId,onDecision:x=>states.push(x)})
 const pages=out.join("\n").split("<clear>").slice(1)
 console.log(mode,states,pages.map(p=>p.split("\n").filter(s=>/Done\.|No decision|not be read/.test(s))))
 expect(pages[2]).toContain("Done.")
 expect(states.at(-1)).toBe(mode==="before"?"done":"idle")
 if(mode==="own")expect(pages[3].split("\n").filter(s=>/^(That is|No decision)/.test(s))).toHaveLength(1)
 expect((await k.lines()).filter(x=>x.action==="lift")).toHaveLength(1)
 }finally{await k.close()}
})
