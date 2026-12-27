import {db} from './base.mts'
import {createEraseLoop} from '../../projects/yaarian/services/backend/src/safety/erase/loop.ts'
const p=await db("schurn")
const q=async sql=>(await p.query(sql)).rows
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,10)n;
INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT n::text,'1',(n+1)::text,now()-interval '100h',now()-interval '55h' FROM generate_series(1,6)n;
INSERT INTO messages SELECT 'm'||n,'1','1','body',now() FROM generate_series(1,1201)n`)
let now=0
const pool={connect:()=>p.connect(),async query(sql,args){
 const r=await p.query(sql,args)
 if(sql.includes("AS ended"))console.log("page",r.rows.map(x=>x.id))
 return r
}}
const make=()=>createEraseLoop({pool,mode:'chats',warn:console.log,candidateLimit:2,now:()=>now,budgetMs:10,pause:async()=>{now+=11}})
const a=make()
for(let i=0;i<4;i++){await a.tick();console.log('remaining',await q('select count(*) from messages'))}
await q(`UPDATE friendships SET chat_erased_at=now() WHERE id='3';UPDATE friendships SET removed_at=now()-interval '58h' WHERE id='4';
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) VALUES ('7','1','8',now()-interval '100h',now()-interval '54h')`)
await a.tick();await a.tick()
console.log('pending',await q("SELECT id FROM friendships WHERE chat_erased_at IS NULL"))
await q("UPDATE friendships SET chat_erased_at=null")
await a.tick();await a.close()
const b=make(),c=make()
await Promise.all([b.tick(),c.tick()])
for(let i=0;i<4;i++)await Promise.all([b.tick(),c.tick()])
console.log('restart pending',await q("SELECT id FROM friendships WHERE chat_erased_at IS NULL"))
await b.close();await c.close();await p.end()
