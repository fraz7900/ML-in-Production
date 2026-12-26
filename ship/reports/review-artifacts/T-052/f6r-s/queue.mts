import {db} from "./base.mts"
import {createEraseLoop} from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts"
import {spawnSync} from "node:child_process"
import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts"
const p=await db("squeue")
const q=async(sql)=>(await p.query(sql)).rows
console.log(await q("SHOW autovacuum"),await q("SHOW autovacuum_naptime"))
for(const schema of ["sfresh","sground"]){
 await q("ALTER TABLE "+schema+".messages SET (autovacuum_analyze_threshold=1,autovacuum_analyze_scale_factor=0)")
 await q("UPDATE "+schema+".messages SET text='after' WHERE id IN ('m1','m2','m3','m4')")
}
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,65)n;
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT lpad(n::text,5,'0'),'1',n::text,now()-interval '90h',now()-interval '55h' FROM generate_series(2,65)n;
 UPDATE erase_line SET line=now()-interval '80h'`)
const u=new URL(readConfig({DEPLOY_ENV:"test"}).DATABASE_URL)
if(u.hostname!=="127.0.0.1")throw Error()
u.pathname="/yaarian_f6rs_test"
u.searchParams.set("options","-c search_path=squeue")
function cli(args,erasing='off'){
 const child=spawnSync(process.execPath,['--import','./projects/yaarian/node_modules/tsx/dist/loader.mjs','projects/yaarian/services/backend/src/safety/erase/main.ts',...args],{env:{DEPLOY_ENV:'test',DATABASE_URL:u.href,ERASING:erasing,TMPDIR:process.env.TMPDIR,XDG_CACHE_HOME:process.env.XDG_CACHE_HOME},encoding:"utf8",timeout:10000})
 console.log(args,erasing,child.status,child.stdout.trim(),child.stderr.length,'stderr bytes')
}
cli(['check']);cli(['go-on','--help']);cli(['check']);cli(['check'],'all');cli(['go-on','--yes'])
const c=await p.connect()
await c.query("BEGIN")
await c.query("SELECT id FROM friendships WHERE id<='00064' FOR UPDATE")
let time=0,ids=[]
const pool={query:(...args)=>p.query(...args),async connect(){
 const inner=await p.connect()
 return {release:(...args)=>inner.release(...args),async query(sql,args){
 if(sql.includes('UPDATE friendships f')){time+=1000; ids.push(args[0])}
 return inner.query(sql,args)
 }}
}}
const loop=createEraseLoop({pool,mode:"chats",now:()=>time,warn:()=>{}})
for(let n=0;n<8;n++){await loop.tick();time+=60000}
console.log('ticks',ids.length,'different',new Set(ids).size,'attempted unlocked 65',ids.includes("00065"),'tried first twice',ids.filter(x=>x==='00002').length)
await loop.close()
await c.query('ROLLBACK')
await c.query("BEGIN")
await c.query("SELECT id FROM friendships WHERE id='00002' FOR UPDATE")
ids=[]
const one=createEraseLoop({pool,mode:"chats",now:()=>time,warn:()=>{}})
await one.tick()
await c.query('ROLLBACK')
c.release()
for(let n=0;n<6;n++)await one.tick()
console.log("single failure retry position",ids.lastIndexOf("00002")+1,"of",ids.length,"last",ids.at(-1))
await one.close()
await p.end()
