import {db} from './base.mts'
import {transact} from '../../projects/yaarian/services/backend/src/db.ts'
import {HttpError} from '../../projects/yaarian/services/backend/src/http.ts'
import {createEraseLoop} from '../../projects/yaarian/services/backend/src/safety/erase/loop.ts'
import {spawnSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const p=await db('scd')
for(const mode of ['plain','ok','over','late','error','lost','rbFail','rbLate','expire','http','httpError','httpLost','httpOver','plainHTTP']){
 let sqls=[],release=[],after=0,now=0,err
 const old=performance.now
 performance.now=()=>now
 try{
 const pool={async connect(){return {async query(sql){
 sqls.push(sql)
 if(sql.startsWith('SET LOCAL')&&sqls.includes("SELECT 1")){
 if(mode==='late')now=1100
 if(['error','httpError','rbFail','rbLate'].includes(mode))throw Error('refused')
 if(['lost','httpLost'].includes(mode))throw Object.assign(Error('lost'),{code:'08006'})
 if(mode==='expire')throw Error("Query read timeout")
 }
 if(sql==='ROLLBACK'&&mode==='rbFail')throw Error('rb broken')
 if(sql==='ROLLBACK'&&mode==='rbLate')return new Promise(()=>{})
 return {rows:[]}
 },release(e){release.push(e?.message||'clean')}}}}
 await transact(pool,async c=>{await c.query("SELECT 1");now=400;if(/http/i.test(mode))throw new HttpError(409,"conflict",true);return 1},{transactionTimeoutMs:mode.startsWith('plain')?undefined:1000,beforeCommit(){if(/over/i.test(mode))now=1100},afterCommit(){after++}})
 }catch(e){err=e.message}finally{performance.now=old}
 console.log(mode,sqls.join(','),err,release,after)
 assert.equal(release.length,1)
 if(mode.startsWith('plain'))assert.deepEqual(sqls,['BEGIN','SELECT 1','COMMIT'])
}
const env={DATABASE_URL:p.options.connectionString,REDIS_URL:"redis://127.0.0.1:1",CONSENT_ERA:"1",LIVEKIT_API_KEY:"example",LIVEKIT_API_SECRET:"x".repeat(32),DISCOVERY_CURSOR_SECRET:"x".repeat(32),LIVEKIT_URL:"wss://voice.example.invalid",LIVEKIT_WEBHOOK_ENABLED:"true",LIVEKIT_ROOM_SCOPE:"exclusive",INVITATION_REQUIRED:"false",FRIEND_CALLS_ENABLED:"false",PORT:"0"}
for(const DEPLOY_ENV of ['production','staging','test','development'])for(const cmd of ['check','dry-run','go-on','go-on --yes']){
const r=spawnSync(process.execPath,['--require','./data/f6d-s/watch.cjs','data/f6d-s/services/backend/dist/safety/erase/main.js',...cmd.split(' ')],{env:{...env,DEPLOY_ENV},encoding:'utf8'})
console.log(DEPLOY_ENV,cmd,r.status,r.stderr.trim(),r.stdout.trim())
}
await p.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,1000)n;
INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT lpad(n::text,25,'0'),l::text,h::text,now()-interval '120 hours',CASE WHEN n<=3000 THEN now()-interval '65h' END FROM (SELECT n,1+(n-1)%499 l,500+(n-1)/499 h FROM generate_series(1,100000)n) t;
ANALYZE accounts; ANALYZE friendships`)
let pages=0,inStep=false
const pool={async connect(){if(inStep)throw Error("injected");return p.connect()},async query(sql,args){
 if(!sql.includes('AS ended'))return p.query(sql,args)
 pages++;inStep=true
 if(pages===2){
 const plan=(await p.query('EXPLAIN (ANALYZE, BUFFERS) '+sql,args)).rows.map(r=>r['QUERY PLAN'])
 writeFileSync('data/f6d-s/plan.txt',plan.join('\n'))
 console.log(plan.filter(l=>/Sort  |Sort Method|Execution Time|Seq Scan on friendships/.test(l)))
 return {rows:[]}
 }
 return p.query(sql,args)
}}
const loop=createEraseLoop({pool,mode:'chats',warn:console.log})
await loop.tick()
inStep=false
await loop.tick()
await loop.close()
await p.end()
await import('./churn.mts')
