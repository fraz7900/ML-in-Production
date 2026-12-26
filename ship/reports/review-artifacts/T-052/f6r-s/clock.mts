import {db} from "./base.mts"
import {createEraseLoop} from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts"
import {advanceLine} from "../../projects/yaarian/services/backend/src/safety/erase/line.ts"
const p=await db("sclock")
const q=async(sql)=>(await p.query(sql)).rows
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,4)n;
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) VALUES ('first','1','2',now()-interval '90h',now()-interval '65h'),('second','3','4',now()-interval '90h',null);
 INSERT INTO messages SELECT id,id,account_b,'copy',now()-interval '70h' FROM friendships;
 UPDATE erase_line SET line=now()+interval '59 min'`)
const future=(await q("SELECT (clock_timestamp()+interval '49h')::text AS t"))[0].t
let injected=0
const pool={query:(...args)=>p.query(...args),async connect(){
 const inner=await p.connect()
 return {release:(...args)=>inner.release(...args),async query(sql,args){
 if(sql.includes("WITH sample AS")){injected++;args=[future,false]}
 return inner.query(sql,args)
 }}
}}
const loopB=createEraseLoop({pool:p,mode:'chats',warn:w=>console.log("B",w)})
let paused=0
const loopA=createEraseLoop({pool,mode:'chats',warn:w=>console.log("A",w),pause:async()=>{
 if(++paused!==1)return
 console.log("clock back",await advanceLine(p))
 await q("BEGIN; INSERT INTO blocks VALUES ('3','4'); UPDATE friendships SET removed_at=clock_timestamp() WHERE id='second'; COMMIT")
 await loopB.tick()
 console.log("before A resumes",await q("SELECT id FROM messages"))
}})
await loopA.tick()
console.log({injected,paused},await q("SELECT id,chat_erased_at-removed_at AS elapsed,EXISTS (SELECT 1 FROM messages m WHERE m.friendship_id=f.id) AS present FROM friendships f ORDER BY id"))
await loopA.close();await loopB.close()
console.log(await q("SELECT schemaname,last_autoanalyze,autoanalyze_count,n_mod_since_analyze FROM pg_stat_user_tables WHERE schemaname IN ('sground','sfresh') AND relname='messages'"))
console.log(await q("SELECT schemaname,tablename,attname FROM pg_stats WHERE schemaname IN ('sground','sfresh') AND tablename='messages' AND attname='text'"))
await p.end()
