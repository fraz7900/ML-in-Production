import {db} from "./base.mts"
import {createEraseLoop} from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts"
import {runEraseCommand} from "../../projects/yaarian/services/backend/src/safety/erase/main.ts"
import {createLogging} from "../../projects/yaarian/services/backend/src/logging.ts"
const p=await db("sloop")
const q=async(sql)=>(await p.query(sql)).rows
const log=[],words=[]
const logger=createLogging(s=>log.push(s))
const warn=w=>{words.push(w);logger.warnNotice(w)}
const check=async()=>console.log('exit',await runEraseCommand(p,['check'],console.log))
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,4)n;
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) VALUES('f','1','2',now()-interval '90h',now()-interval '65h');
 INSERT INTO messages VALUES('m','f','1','copy',now());
 UPDATE erase_line SET line=now()-interval '75h'`)
const loop=createEraseLoop({pool:p,mode:"chats",warn})
console.log("stalled with late chat"); await check();await loop.tick()
await q("DELETE FROM erase_line")
console.log("missing"); await check(); await loop.tick()
await q("INSERT INTO erase_line VALUES(1,clock_timestamp()-interval '49h')")
const off=createEraseLoop({pool:p,mode:"off",warn})
await off.tick()
console.log("off",await q("SELECT count(*), (SELECT line>now()-interval '48h1m' FROM erase_line) AS moved FROM messages"))
await loop.tick()
console.log("words vs logs",words,log)
await loop.close();await off.close()
await q(`UPDATE accounts SET status='closed',line_id=gen_random_uuid(),closed_at=now()-interval '26h' WHERE id='4';
 INSERT INTO account_erasures SELECT '4',closed_at,closed_at+interval '30 days','synthetic',closed_at+interval '24h' FROM accounts WHERE id='4'`)
console.log('26h receipt alone');await check()
await q(`INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT lpad(n::text,5,'0'),'1','2',now()-interval '90h',now()-interval '55h' FROM generate_series(1,51)n`)
const locker=await p.connect()
await locker.query("BEGIN")
await locker.query("SELECT id FROM friendships WHERE id<='00050' FOR UPDATE")
let time=0,attempts=[]
const wrapped={query:(...args)=>p.query(...args),async connect(){
 const c=await p.connect()
 return {release:(...args)=>c.release(...args),async query(sql,args){
 if(sql.includes('UPDATE friendships f')){time+=1000; attempts.push(args[0])}
 return c.query(sql,args)
 }}
}}
const retry=createEraseLoop({pool:wrapped,mode:'chats',now:()=>time,warn})
for(let n=0;n<6;n++){await retry.tick();time+=60000}
console.log("attempts per 10s tick with 1s charged per attempt",attempts.length,new Set(attempts).size,attempts.includes('00051'))
await retry.close()
await locker.query("ROLLBACK")
locker.release()
let stop,stopping
const stoppingPool={connect:()=>p.connect(),async query(sql,args){
 const rows=await p.query(sql,args)
 if(sql.includes('ORDER BY')){stopping=stop.close();console.log("close requested before step",rows.rows[0])}
 return rows
}}
stop=createEraseLoop({pool:stoppingPool,mode:'chats',warn})
await stop.tick();await stopping
console.log("after stop",await q("SELECT id FROM friendships WHERE chat_erased_at IS NOT NULL AND id<>'f'"))
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(5,3005)n;
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT 'g'||n,'1',n::text,now()-interval '90h',now()-interval '55h' FROM generate_series(5,3005)n;
 INSERT INTO messages SELECT id,id,'1','body',now() FROM friendships WHERE id LIKE 'g%';
 INSERT INTO friendships(id,account_a,account_b,since) VALUES('live','2','3',now());
 ANALYZE friendships; ANALYZE accounts`)
const load=createEraseLoop({pool:p,mode:'chats',warn})
const t=performance.now()
let done=false
const work=load.tick().finally(()=>done=true)
const timings=[]
while(!done){
 const start=performance.now()
 await q("SELECT f.id FROM friendships f JOIN accounts a ON f.account_b=a.id WHERE f.account_a='2' AND f.removed_at IS NULL AND a.status='active'")
 timings.push(performance.now()-start)
 await new Promise(r=>setTimeout(r,30))
}
await work
console.log("load ms",Math.round(performance.now()-t),"live reads",timings.length,"p95 ms",timings.sort((a,b)=>a-b)[Math.floor(.95*timings.length)],"finished",await q("SELECT count(*) FROM friendships WHERE chat_erased_at IS NOT NULL AND id LIKE 'g%'"))
await load.close()
await p.end()
