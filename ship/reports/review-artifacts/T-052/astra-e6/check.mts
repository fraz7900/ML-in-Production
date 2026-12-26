import {randomUUID} from 'node:crypto'
import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts'
import {buildApp} from '../../projects/yaarian/services/backend/src/app.ts'
import {lockPairKeys} from '../../projects/yaarian/services/backend/src/db.ts'
import {keyedActiveFriendship} from '../../projects/yaarian/services/backend/src/friends.ts'
import {lift} from '../../projects/yaarian/services/backend/src/staff/decide.ts'
import {processInboxEvent} from '../../projects/yaarian/services/backend/src/rooms/join-check.ts'
import {deleteOldTalkRequests} from '../../projects/yaarian/services/backend/src/talk/retention.ts'
import assert from 'node:assert/strict'
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_e6_test')
const db=await isolatedDatabase()
const app=buildApp({...db})
const q=(s,...p)=>db.pool.query(s,p)
const send=(u,method,url,payload?)=>app.inject({method,url,headers:u?{authorization:'Bearer '+u.sessionToken}:{},payload})
const reg=(installId,handle)=>send(null,'POST','/v1/accounts',{installId,handle,clientVersion:'1.0.0',acceptedTermsVersion:'2026-12-16',declaredAdult:true})
const day="interval '31 days'"
try {
console.log((await q("select count(distinct table_name),count(*) as columns from information_schema.columns where table_schema=current_schema() and table_name <> 'room_reconciliation'")).rows)
const phone=randomUUID()
const l=(await reg(phone,'linden')).json(), d=(await reg(randomUUID(),'birch')).json()
const L=l.accountId,D=d.accountId
assert(L&&D)
const r=await send(l,'POST','/v1/friend-requests',{to:D,introPromptId:'new_here'})
assert.equal(r.statusCode,201)
const rid=r.json().id
const f='fshp_'+'f'.repeat(24), c='call_'+'c'.repeat(24), t='treq_'+'t'.repeat(24), k=randomUUID()
await q("insert into friendships(id,account_a,account_b,since) values($1,$2,$3,now()-interval '32 days')",f,...[L,D].sort())
await q("insert into consent_writers(friendship_id,account_id,writer) values($1,$2,$3)",f,L,k)
await q("insert into consent_ops select $1,$2,$3,gen_random_uuid() from generate_series(1,501)",f,L,k)
await q("insert into consents values ($1,$2)",f,L)
await q("insert into calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at) values($1,$2,$3,$4,'ended',now()-"+day+",now()-"+day+"+interval '60 seconds')",c,f,L,D)
await q("insert into call_participants values($1,$2,'identity')",c,L)
await q("insert into talk_requests(id,kind,requester,recipient,language,prompt_id,status,idempotency_key,created_at,expires_at,closed_at) values($1,'practice',$2,$3,'en','practice_short','accepted',$4,now()-"+day+",now()-"+day+"+interval '60 seconds',now()-"+day+"+interval '1 second')",t,L,D,k)
const p='call_'+'p'.repeat(24)
await q("insert into calls(id,kind,talk_request_id,caller,callee,state,created_at,accepted_at,planned_end_at,ended_at,end_kind) values($1,'practice',$2,$3,$4,'ended',now()-"+day+",now()-"+day+",now()-"+day+"+interval '5 minutes',now()-"+day+"+interval '2 minutes','hangup')",p,t,L,D)
await q("insert into call_attendance(call_id,account_id,room_sid,participant_sid,joined_at) values($1,$2,'RM_x','PA_x',now()-"+day+")",p,L)
assert.equal((await send(d,'DELETE','/v1/account')).statusCode,200)
await q("update account_erasures set asked_at=now()-interval '29 days',due_at=now()+interval '1 day',sign_in_hash=null,sign_in_kept_until=null")
await q("update friend_requests set created_at=now()-"+day)
const observe=async()=>{
const post=async(path,body)=>(await send(l,'POST','/v1/'+path,body)).statusCode
console.log('request action, end, token, talk retry, register, sign-in',
await post('friend-requests/'+rid+'/actions',{action:'cancel',requestId:rid}),
await post('calls/'+c+'/actions',{action:'end',callId:c}),
await post('calls/'+c+'/token',undefined),
await post('talk-requests',{to:D,kind:'practice',language:'en',promptId:'practice_short',idempotencyKey:k}),
(await reg(phone,'larch')).statusCode,(await send(l,'GET','/v1/account/status')).statusCode)
}
await observe()
const w=await db.pool.connect(), reader=await db.pool.connect()
try {
await w.query('begin')
await w.query("set local statement_timeout='2s'")
await lockPairKeys(w,[D,L],'exclusive')
await w.query("select * from friendships for update")
await reader.query('begin')
await reader.query("set local statement_timeout='4s'")
const pid=(await reader.query("select pg_backend_pid() as id")).rows[0].id
const read=keyedActiveFriendship(reader,f,L).then(()=> 'read',e=>e.status??e.name)
let waited=false
for(let i=0;i<100&&!waited;i++) waited=(await q("select cardinality(pg_blocking_pids($1))>0 as w",pid)).rows[0].w
assert(waited)
assert.equal((await w.query("select * from livekit_inbox where state='pending'")).rowCount,0)
await q("insert into livekit_inbox(event_id,kind,event_created_at,room_name,room_sid,identity,participant_sid) values('late','participant_joined',0,$1,'RM_x','identity','PA_x')",c)
await w.query("delete from pair_notice")
await w.query("delete from consent_writers")
console.log('consent_ops after one writer', (await w.query('select count(*) from consent_ops')).rows)
for(const table of ['consent_owners','consents','call_attendance','call_participants','calls','call_refs','friendships','talk_requests','friend_requests'])await w.query('delete from '+table)
await w.query('commit')
console.log('overlap friendship read',await read)
console.log('late join',await processInboxEvent(db,'late'),(await q("select state from livekit_inbox")).rows)
} finally {await reader.query('rollback');reader.release();await w.query('rollback');w.release()}
await observe()
const x=(await reg(randomUUID(),'cedar')).json()
await q("update accounts set status='suspended' where id=$1",x.accountId)
console.log('restore of barred snapshot with list but skipping barred, lift', (await lift({pool:db.pool},'s1',x.accountId)).answer,(await q("select status from accounts where id=$1",x.accountId)).rows,(await send(x,'GET','/v1/account/status')).statusCode)
await q("insert into talk_requests(id,kind,requester,recipient,language,prompt_id,status,idempotency_key,created_at,expires_at,closed_at) values($1,'practice',$2,$3,'en','practice_short','declined',$4,now()-interval '3 days',now()-interval '3 days'+interval '60 seconds',now()-interval '3 days'+interval '1 second')",t,L,D,k)
await deleteOldTalkRequests(db.pool,48)
console.log('day 3 non-accepted',(await q("select count(*) from talk_requests")).rows)
} finally {await app.close();await db.close()}
