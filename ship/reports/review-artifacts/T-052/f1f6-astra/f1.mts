import {admin,db,name} from "./base.mts"
import {readFile,readdir} from "node:fs/promises"
import {advanceLine} from "../../projects/yaarian/services/backend/src/safety/erase/line.ts"
import {keyedActiveFriendship} from "../../projects/yaarian/services/backend/src/friends.ts"
const root=admin()
await root.query("CREATE DATABASE yaarian_f1f6s_test")
await root.end()
const p=await db("sground",false)
const q=(sql)=>p.query(sql).then(x=>x.rows)
const dir="projects/yaarian/services/backend/migrations/"
const sql=await readFile(dir+"042_erase_ground.sql","utf8")
for(const f of (await readdir(dir)).sort())if(f<"042")await q(await readFile(dir+f,"utf8"))
const seed=`INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES('a','sample_a',now(),true),('b','sample_b',now(),true);
 INSERT INTO friendships(id,account_a,account_b,since) VALUES('f','a','b',now());
 INSERT INTO messages SELECT 'm'||n,'f','b','sample_'||n,now() FROM generate_series(1,100000)n`
const stats="SELECT tablename,attname FROM pg_stats WHERE schemaname=current_schema() AND ((tablename='accounts' AND attname='handle') OR tablename='accounts_handle' OR (tablename='messages' AND attname='text'))"
await q(seed)
await q('ANALYZE accounts; ANALYZE messages')
console.log('before',await q(stats))
const chat=await p.connect(),migration=await p.connect()
await chat.query("BEGIN")
let release,signal
const wait=new Promise(r=>release=r), hit=new Promise(r=>signal=r)
const run=keyedActiveFriendship({async query(...args){
 const result=await chat.query(...args)
 if(args[0].startsWith('SELECT * FROM friendships')){signal(); await wait}
 return result
}},'f','a').then(()=>'chat ok',e=>'chat '+e.code).finally(()=>chat.query("ROLLBACK"))
await hit
const m=migration.query(sql).then(()=>'migration ok',e=>'migration '+e.code)
for(let i=0;i<100;i++){
 if((await q("SELECT 1 FROM pg_locks WHERE pid="+migration.processID+" AND relation='friendships'::regclass AND NOT granted")).length){console.log('migration waiting on friendships');break}
 await new Promise(r=>setTimeout(r,10))
}
release()
const results=await Promise.all([run,m])
console.log(results)
chat.release();migration.release()
if(results[1]!=='migration ok')await q(sql)
await q("VACUUM (ANALYZE) accounts")
await q("VACUUM (ANALYZE) messages")
console.log('post vacuum analyze',await q(stats))
await q("UPDATE erase_line SET line='2026-05-30 11:00Z'")
console.log(await advanceLine(p,{now:"2026-06-01T12:00:00.123987Z"}))
console.log(await q("SELECT line::text,'2026-05-30T12:00:00.123500Z'::timestamptz < line AS due FROM erase_line"))
console.log('exactly 24 hours later',await advanceLine(p,{now:"2026-06-02T12:00:00.123987Z"}))
await p.end()
const fresh=await db("sfresh")
await fresh.query(seed)
await fresh.query("ANALYZE accounts; ANALYZE messages")
console.log('fresh stats', (await fresh.query(stats)).rows)
await fresh.end()
