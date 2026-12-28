import assert from 'node:assert/strict'
import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts'
import {eraseMap} from '../../projects/yaarian/services/backend/src/safety/erase/map.ts'
delete process.env.DATABASE_URL
process.env.NODE_ENV='test'
process.env.YAARIAN_TEST_DATABASE='yaarian_t052s1a_test'
const s=await isolatedDatabase()
const q=(sql:string)=>s.pool.query(sql)
const a="'acct_aaaaaaaaaaaaaaaaaaaaaaaa'",b="'acct_bbbbbbbbbbbbbbbbbbbbbbbb'",t="'treq_cccccccccccccccccccccccc'",c="'call_dddddddddddddddddddddddd'",u="'00000000-0000-4000-8000-000000000001'"
try{
const cols=(await q("select table_name||'.'||column_name as col from information_schema.columns where table_schema=current_schema() and is_nullable='NO'")).rows.map(r=>r.col)
const empty=Object.entries(eraseMap).flatMap(([table,e])=>e.columns.flatMap(([names,d])=>d==='emptied'?names.map(n=>table+'.'+n):[]))
console.log('NOT NULL emptied',empty.filter(n=>cols.includes(n)))
console.log('counts',Object.keys(eraseMap).length,Object.values(eraseMap).reduce((n,e)=>n+e.columns.flatMap(row=>row[0]).length,0))
await q(`
INSERT INTO accounts(id,handle,terms_version,declared_adult,bio) values (${a},'alice',current_date,true,'marker'),(${b},'bob',current_date,true,'marker');
INSERT INTO friendships(id,account_a,account_b,since) values ('f',${a},${b},now());
INSERT INTO messages values ('m','f',${a},'marker',now());
INSERT INTO consent_writers(friendship_id,account_id,writer) values('f',${a},${u});
INSERT INTO consent_ops values('f',${a},${u},${u});
INSERT INTO consents values('f',${a});
INSERT INTO calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at) values('friend','f',${a},${b},'ended',now(),now());
INSERT INTO call_participants values('friend',${a},'cp');
INSERT INTO room_cleanup(call_id) values('friend');
INSERT INTO room_provisioning(call_id,nonce,kind,state) values('friend','nonce','accept','ambiguous');
INSERT INTO livekit_inbox(event_id,kind,event_created_at,room_name,room_sid) values('event','room_started',1,'friend','RM_1');
INSERT INTO talk_requests (id,kind,requester,recipient,language,prompt_id,status,idempotency_key,created_at,expires_at,closed_at) values (${t},'practice',${a},${b},'en','practice_short','accepted',${u},now(),now()+interval '2 minutes',now());
INSERT INTO calls(id,kind,talk_request_id,caller,callee,state,created_at,accepted_at,ended_at,planned_end_at,end_kind) values(${c},'practice',${t},${a},${b},'ended',now(),now(),now(),now()+interval '5 minutes','hangup');
INSERT INTO call_attendance(call_id,account_id,room_sid,participant_sid,joined_at) values(${c},${a},'RM_1','PA_1',now());
INSERT INTO reports(id,reporter,target,context,category,message_id,evidence_text,evidence_sent_at,created_at,retain_until) values ('r',${b},${a},'chat','spam','m','marker',now(),now(),now()+interval '30 days');
INSERT INTO reports(id,reporter,target,context,category,call_id,created_at,retain_until) values ('r2',${b},${a},'call','spam','friend',now(),now()+interval '30 days');
INSERT INTO account_erasures values(${a},now()-interval '30 days',now(),'old marker',now()-interval '29 days');
INSERT INTO sessions values('marker',${a},now());
INSERT INTO invitations values(repeat('a',64),now(),now()+interval '14 days',${a});
INSERT INTO friend_requests(id,sender,recipient,intro_prompt_id,created_at,expires_at) values('req',${a},${b},'intro',now(),now());
`)
for(const table of ['friendships','calls','talk_requests','consent_owners'])await assert.rejects(q('DELETE FROM '+table),(e:any)=>{console.log(table,e.constraint);return e.code==='23503'})
for(const table of ['sessions','invitations','friend_requests','messages','consent_ops','consent_writers','consent_owners','consents','pair_notice','room_cleanup','room_provisioning','call_participants','calls','talk_requests','friendships','call_attendance']){
 const n=(await q('DELETE FROM '+table)).rowCount
 console.log(table,n);assert.ok(n)
}
for(const [name,e] of Object.entries(eraseMap))if(e.countBeforeFinish)assert.equal((await q('SELECT * FROM '+name)).rowCount,0)
console.log('all counts zero', (await q('SELECT (select count(*) from reports) reports,(select count(*) from call_refs) refs,(select count(*) from livekit_inbox) pending,(select count(sign_in_hash) from account_erasures) expired_hashes')).rows)
}finally{await s.close()}
