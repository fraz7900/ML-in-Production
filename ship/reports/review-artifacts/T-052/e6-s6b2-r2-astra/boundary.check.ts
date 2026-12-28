import {makeKit} from "./kit.ts"
import {createEraseLoop} from "@erase/loop.js"
import {runEraseCommand} from "@erase/main.js"
import {readConfig} from "@backend/config.js"
const {world,sql,make,minutes,standing,erase,numbers,tapped}=makeKit()
const people=[{id:"aaa",state:"closed",hours:700},{id:"bbb",state:"open"}]
const pair={id:"f1",a:people[0],b:people[1],chat:true,consent:true,messages:1,calls:[],removed:null}
const loop=async (extra={})=>createEraseLoop({mode:"all",pool:world.pool,consentEra:Number((await sql("select era from consent_era"))[0].era),warn:console.log,pause:async()=>{},...extra})
it("exact line boundaries at one frozen PostgreSQL time",async()=>{
 for(const age of ["24 hours -1 microsecond","24 hours","24 hours 1 microsecond","48 hours 1 microsecond","72 hours -1 microsecond","72 hours","72 hours 1 microsecond"]){
 await sql("TRUNCATE accounts CASCADE")
 await make({people,pairs:[pair],requests:[],lineAt:48})
 const [{at}]=await sql("SELECT date_trunc('second',now())::text AS at")
 await sql("UPDATE erase_line SET line=$1::timestamptz-$2::interval",[at,age])
 let hits=0
 const patch=text=>text.replace(/(statement_timestamp|clock_timestamp)\(\)/g,()=>{hits++;return "'"+at+"'::timestamptz"})
 const pool=Object.create(world.pool,{query:{value:(text,args)=>world.pool.query(patch(text),args)},connect:{value:async()=>{
   const db=await world.pool.connect()
   return Object.create(db,{release:{value:e=>db.release(e)},query:{writable:true,value:q=>{
    return db.query(typeof q==="string"?patch(q):{...q,text:patch(q.text)})
   }}})
 }}})
 const dry=await erase("dry-run",{},pool)
 const l=await loop({pool})
 await l.tick()
 const gone=1-(await standing()).messages
 console.log("fixed time",age,hits,dry.lines[0],gone)
 expect(hits).toBeGreaterThan(2)
 const wait=age==="24 hours -1 microsecond"||age==="72 hours 1 microsecond"
 expect([dry.code,gone]).toEqual(wait?[1,0]:[0,1])
 if(wait){
 const r=await runEraseCommand(pool,["go-on","--yes"],console.log)
 await l.tick()
 expect([r,(await standing()).messages]).toEqual(age.startsWith("24")?[1,1]:[0,0])
 }
 await l.close()
 }
})
