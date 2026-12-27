import {db} from './base.mts'
import {spawnSync} from 'node:child_process'
import {advanceLine,goOnLine} from '../../projects/yaarian/services/backend/src/safety/erase/line.ts'
import {createEraseLoop} from '../../projects/yaarian/services/backend/src/safety/erase/loop.ts'
import {createLogging} from '../../projects/yaarian/services/backend/src/logging.ts'
import {runEraseCommand} from '../../projects/yaarian/services/backend/src/safety/erase/main.ts'
import {eraseChatStep} from '../../projects/yaarian/services/backend/src/safety/erase/chat-step.ts'
const p=await db('smore')
const q=async sql=>(await p.query(sql)).rows
const setup="UPDATE erase_line SET line='2026-01-01T00:00:00.123456Z'"
const get=()=>q("SELECT line::text FROM erase_line")
for(const [a,b,op] of [[4,3,false],[5,4,false],[4,10,true],[10,4,false],[4,5,false]]){
 await q(setup)
 const c=await p.connect()
 await c.query("BEGIN")
 await c.query("SELECT * FROM erase_line FOR UPDATE")
 const t=d=>({now:'2026-01-'+String(d).padStart(2,'0')+'T00:00:00.123456Z'})
 const first=(a===10?goOnLine:advanceLine)(p,t(a))
 await new Promise(r=>setTimeout(r,25))
 const second=(op?goOnLine:advanceLine)(p,t(b))
 await new Promise(r=>setTimeout(r,25))
 await c.query("COMMIT")
 c.release()
 console.log('race',a,b,(await Promise.all([first,second])).map(x=>x.reason??x.status),await get())
}
await q(`UPDATE erase_line SET line=now()-interval '49h';
INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES('a','aaa',now(),true),('b','bbb',now(),true);
INSERT INTO friendships(id,account_a,account_b,since,removed_at) VALUES('f','a','b',now()-interval '90h',now()-interval '65h');
INSERT INTO messages VALUES('m','f','a','hidden',now()-interval '70h')`)
const warn=createLogging(l=>console.log(l.trim())).warnNotice
let away=true
const loop=createEraseLoop({pool:{connect(){if(away)throw Error('down');return p.connect()},query:(...args)=>p.query(...args)},mode:'chats',warn,pause:async()=>{}})
await loop.tick();away=false;await loop.tick()
console.log('back',await q("SELECT count(*) FROM messages"))
await q(`UPDATE friendships SET chat_erased_at=null,removed_at=now()-interval '50h';
INSERT INTO messages VALUES('m','f','a','hidden',now()-interval '70h')`)
let shift=0
// Inject a clock offset only at statement sampling; the database executes the rest.
const clockPool={async connect(){
 const c=await p.connect()
 return {release:(...args)=>c.release(...args),query(sql,args){
  if(sql.includes('AS c') || sql.includes('UPDATE friendships f'))shift=-4
  return c.query(sql.replaceAll('statement_timestamp()',"(statement_timestamp()+interval '"+shift+" hours')"),args)
 }}
}}
console.log('back between delete and count',await eraseChatStep(clockPool,'f'))
shift=0
console.log('back before final update',await eraseChatStep(clockPool,'f'),await q('SELECT chat_erased_at FROM friendships'))
await q("UPDATE erase_line SET line=now()-interval '80h'")
const env={DEPLOY_ENV:'production',DATABASE_URL:p.options.connectionString,REDIS_URL:"redis://127.0.0.1:1",CONSENT_ERA:"1",LIVEKIT_API_KEY:"example",LIVEKIT_API_SECRET:"x".repeat(32),DISCOVERY_CURSOR_SECRET:"x".repeat(32),LIVEKIT_URL:"wss://voice.example.invalid",LIVEKIT_WEBHOOK_ENABLED:"true",LIVEKIT_ROOM_SCOPE:"exclusive",INVITATION_REQUIRED:"false",FRIEND_CALLS_ENABLED:"false",PORT:"0"}
if(new URL(env.DATABASE_URL).pathname!='/yaarian_f6eo_test')throw Error()
for(const extra of [{ERASING:'invalid'},{},{ERASING:'off'}]){
 const {status,stdout,stderr}=spawnSync(process.execPath,['data/f6e-o/services/backend/dist/safety/erase/main.js','go-on','--yes'],{env:{...env,...extra},encoding:'utf8',timeout:8000})
 console.log('production simulation',extra,status,stdout,stderr,await get())
}
await p.end()
