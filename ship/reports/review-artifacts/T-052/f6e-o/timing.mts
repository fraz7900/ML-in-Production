import {db} from "./base.mts"
import {transact} from "../../projects/yaarian/services/backend/src/db.ts"
import {eraseChatStep} from "../../projects/yaarian/services/backend/src/safety/erase/chat-step.ts"
import {createEraseLoop} from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts"
import {spawnSync} from "node:child_process"
const p=await db("stiming")
const q=async (sql,...args)=>(await p.query(sql,...args)).rows
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES('a','aaaa',now(),true),('b','bbbb',now(),true);
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) VALUES('f','a','b',now()-interval '90h',now()-interval '30h');
 INSERT INTO messages VALUES('m','f','a','sample',now()-interval '70h');
 UPDATE erase_line SET line=now()-interval '25h'`)
for(const cmd of ["check","dry-run"]){
 const r=spawnSync(process.execPath,["data/f6e-o/services/backend/dist/safety/erase/main.js",cmd],{env:{DEPLOY_ENV:'test',DATABASE_URL:p.options.connectionString},encoding:"utf8"})
 console.log(cmd,r.status,r.stdout,r.stderr)
}
console.log('step',await eraseChatStep(p,'f'))
await q("UPDATE friendships SET removed_at=now()-interval '51h'; UPDATE erase_line SET line=now()-interval '48h'")
const pause=ms=>new Promise(r=>setTimeout(r,ms))
const c=await p.connect()
const begin=async()=>{await c.query("BEGIN");await c.query("SELECT 1 FROM messages FOR UPDATE")}
const untilBlocked=async()=>{
 for(let i=0;i<50;i++){
 const locked=await q("SELECT 1 FROM pg_locks WHERE NOT granted AND $1=ANY(pg_blocking_pids(pid))",[c.processID])
 if(locked.length)return true
 await pause(3)
 }
 return false
}
// Model a DB clock change by adding a mutable offset to its statement time.
await q("CREATE TABLE shift(hours int); INSERT INTO shift VALUES(0)")
const model={async connect(){
 const client=await p.connect()
 return {release:err=>client.release(err),query:(sql,args)=>client.query(sql.replaceAll('statement_timestamp()',"(statement_timestamp()+(SELECT hours FROM shift)*interval '1 hour')"),args)}
}}
await begin()
const step=eraseChatStep(model,'f')
console.log("delete waiting",await untilBlocked())
await q("UPDATE shift SET hours=-10")
await c.query('COMMIT')
console.log("back during lock wait",await step,await eraseChatStep(model,'f'),await q("SELECT chat_erased_at FROM friendships"))
await q("INSERT INTO messages VALUES('more','f','a','sample',now()-interval '70h')")
let socket
const releases=[]
const lost={async connect(){
 const client=await p.connect()
 return new Proxy(client,{get(t,k){
 if(k==='query')return req=>{
 if(req.text==='COMMIT'){socket=t.connection.stream;socket.pause()}
 return t.query(req)}
 if(k==='release')return err=>{releases.push(err?.message);t.release(err)}
 return t[k]
 }})
}}
try{await eraseChatStep(lost,'f')}catch(e){console.log("lost reply",e.message,releases)}finally{socket?.resume()}
console.log('after lost',await q("SELECT count(*) FROM messages"),'retry',await eraseChatStep(p,'f'))
await q("UPDATE friendships SET chat_erased_at=null")
const lag={async connect(){
 const client=await p.connect()
 return new Proxy(client,{get(t,k){
 if(k==='query')return async req=>{
 const res=await t.query(req)
 if(req.text.startsWith("SET LOCAL statement_timeout")&& ++sets===3)await pause(430)
 return res
 }
 if(k==='release')return t.release.bind(t)
 return t[k]
 }})
}}
let sets=0
let signal
const locked=new Promise(r=>signal=r)
const start=performance.now(),ms=()=>Math.round(performance.now()-start)
const tx=transact(lag,async db=>{
 await db.query("SELECT 1 FROM friendships FOR UPDATE");signal()
 await db.query("SELECT pg_sleep(2)")
},{transactionTimeoutMs:1000,statementTimeoutMs:1000}).catch(e=>console.log("SET delayed",ms(),e.message))
await locked
await c.query("SELECT 1 FROM friendships FOR UPDATE")
console.log("second connection got row lock",ms())
await tx
c.release()
await p.end()
