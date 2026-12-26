import pg from '../../projects/yaarian/node_modules/pg/lib/index.js'
import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
import {lockPairKeys,lockAccountForStatus,transact} from '../../projects/yaarian/services/backend/src/db.ts'
import {lookupSession} from '../../projects/yaarian/services/backend/src/auth/session-lookup.ts'
import assert from 'node:assert/strict'
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_e6r2_test')
const url=new URL(readConfig().DATABASE_URL)
assert.equal(url.hostname,'127.0.0.1')
url.pathname='/yaarian_astra_e6r2_test'
const pool=new pg.Pool({connectionString:url.href,max:3,connectionTimeoutMillis:2000,statement_timeout:3000})
const q=(sql,values=[])=>pool.query(sql,values)
const id=c=>'acct_'+c.repeat(24)
const a=id('x'), d=id('y'), e=id('w')
try {
 for(const i of [a,d,e]) await q("insert into accounts(id,handle,terms_version,declared_adult) values($1,$1,'2026-12-16',true)",[i])
 await q("insert into sessions values('synthetic',$1,now()+interval '1 day')",[a])
 await q("create temp table backup_session as select * from sessions where token_hash='synthetic'")
 await q("delete from sessions where token_hash='synthetic'")
 console.log('after sign out',Boolean(await lookupSession(pool,'synthetic')))
 await q('insert into sessions select * from backup_session')
 console.log('after restoring just that row, no closing',Boolean(await lookupSession(pool,'synthetic')))
 await q("update accounts set status='closed',closed_at=now()-interval '28 days',line_id=gen_random_uuid() where id in ($1,$2)",[d,e])
 await q("alter table accounts add column used int not null default 0")
 await q("insert into friend_requests(id,sender,recipient,intro_prompt_id,status,created_at,expires_at) values('r1',$1,$2,'new_here','cancelled',now()-interval '29 days',now()-interval '27 days'),('r2',$3,$1,'new_here','declined',now()-interval '29 days',now()-interval '27 days')",[a,d,e])
 const read=async db=>(await db.query("select used, (used>0 or exists(select from friend_requests where sender=$1 or (recipient=$1 and status='declined' and not held))) as must_ask from accounts where id=$1",[a])).rows[0]
 const first=await pool.connect()
 try {
  await first.query('begin')
  await lockPairKeys(first,[a,d],'exclusive')
  await first.query('update accounts set used=greatest(used,2) where id=$1',[a])
  await first.query("delete from friend_requests where id='r1'")
  const second=transact(pool,async db=>{
   await lockPairKeys(db,[a,e],'exclusive')
   await db.query('update accounts set used=greatest(used,1) where id=$1',[a])
   await db.query("delete from friend_requests where id='r2'")
  })
  await new Promise(r=>setTimeout(r,50))
  console.log('other eraser waiting on account row',(await q("select count(*)::int as n from pg_stat_activity where datname=current_database() and wait_event_type='Lock'")).rows[0].n)
  await first.query('commit')
  await second
 } finally {first.release()}
 console.log('registration read after both',await transact(pool,async db=>{await lockAccountForStatus(db,a);return read(db)}))
 await q("insert into call_refs(id) values('retired')")
 await q("insert into livekit_inbox(event_id,kind,event_created_at,room_name,room_sid) values('late','room_started',1,'retired','sid')")
 console.log('refs pruned while pending',(await q("delete from call_refs r where id='retired' and not exists(select from reports where call_id=r.id) and not exists(select from call_attendance where call_id=r.id)")).rowCount)
 console.log('still pending',(await q("select from livekit_inbox where state='pending' and room_name='retired'")).rowCount)
} finally {await pool.end()}
