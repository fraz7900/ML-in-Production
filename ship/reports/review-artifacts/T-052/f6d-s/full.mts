import {db} from './base.mts'
import {createEraseLoop} from '../../projects/yaarian/services/backend/src/safety/erase/loop.ts'
import {createLogging} from '../../projects/yaarian/services/backend/src/logging.ts'
import {runEraseCommand} from '../../projects/yaarian/services/backend/src/safety/erase/main.ts'
const p=await db('sfull')
await p.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,5502)n;
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT lpad(n::text,5,'0'),'1',(n+1)::text,now()-interval '90h',now()-interval '65h' FROM generate_series(1,5501)n;
 ANALYZE accounts; ANALYZE friendships;`)
let list=[],round=0, seen=new Set(), lists=0
const pool={async query(sql,args){
 if(!sql.includes('AS ended'))return p.query(sql,args)
 const result=await p.query(sql,args);lists++
 const page=result.rows.map(r=>r.id)
 console.log(round,'remembered',args.slice(0,-1),'page',page[0],page.at(-1))
 list.push([args.slice(0,-1),page])
 return result
},async connect(){
 // Real advance, late, selector and healthy pair. Deterministic fast failures on older pairs.
 if(lists===round && round>0){
 const id=list.at(-1)[1].shift()
 if(id==="05501" && !list.at(-1).second){list.at(-1).second=true;list.at(-1)[1].unshift(id)}
 if(id!=="05501"){seen.add(id);throw Error("step unavailable")}
 }
 return p.connect()
}}
const loop=createEraseLoop({pool,mode:'chats',warn:createLogging(l=>console.log(l.trim())).warnNotice})
for(round=1;round<=23;round++){
 await loop.tick()
 if(round===12)console.log('failed IDs so far',seen.size,(await p.query("SELECT chat_erased_at IS NOT NULL AS stamped FROM friendships WHERE id='05501'")).rows)
 if(round===23)console.log('same ordered memory at rounds 12 and 23',JSON.stringify(list[11][0])===JSON.stringify(list[22][0]))
}
console.log('unique failures',seen.size,'healthy pending',(await p.query("SELECT chat_erased_at IS NULL AS pending FROM friendships WHERE id='05501'")).rows)
console.log('check exit',await runEraseCommand(p,['check']))
await loop.close()
await p.query("UPDATE friendships SET chat_erased_at=now() WHERE id<'05501'")
await createEraseLoop({pool:p,mode:'chats',warn:()=>{}}).tick()
console.log('healthy control stamped',(await p.query("SELECT chat_erased_at IS NOT NULL AS stamped FROM friendships WHERE id='05501'")).rows)
await p.end()
