import {it,expect} from 'vitest'
import {kit,decisionsOn} from './s/kit.js'
it.each(["account","bio","report","deleted"])("reading %s",async mode=>{
 const k=await kit()
 try{
 const a=await k.people.person(),b=await k.people.person()
 await k.sql("UPDATE accounts SET bio='Before' WHERE id=$1",[b.accountId])
 await k.report(a,b)
 let armed=false,hit=0
 const pool={connect:async()=>{if(armed){armed=false;hit++;throw Error("read failed")}return k.command.connect()}}
 const fail=async()=>{armed=true;return {answer:"unsure"}}
 const words=mode==="account"?["s","1","suspend"]:mode==="report"?["p","preserve"]:["e","empty"]
 const deleted=mode==="deleted"
 const pages=(await k.stand(["1","1",...words,"","b","b","q"],{pool,act:{preserve:fail,suspend:fail,emptyBio:deleted?async()=>{
 expect((await decisionsOn(k.command,"s2").suspend(b.accountId,"rules")).answer).toBe("done")
 await k.remove(b)
 return {answer:"unsure"}
 }:fail}})).join("\n").split("<clear>")
 const message=deleted?"That account was closed or deleted.":"What was true then could not be read. Look again before doing anything."
 expect(hit).toBe(deleted?0:1)
 const p=pages[4]
 console.log(mode,p.split("\n").filter(l=>/Now:|deleted|could not|not known/.test(l)))
 expect(p).toContain(deleted?"Now: suspended":"Now: active")
 if(deleted)expect(p).toContain("The person has deleted this account.")
 expect(p.split(message)).toHaveLength(2)
 expect(pages[5]).not.toContain(message)
 expect(pages[5]).toContain("It is not known whether it was done.")
 }finally{await k.close()}
})
