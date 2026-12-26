import pg from '../../projects/yaarian/node_modules/pg/lib/index.js'
import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
import {testDatabaseUrl} from '../../projects/yaarian/services/backend/src/test-db.ts'
import {migrate} from '../../projects/yaarian/services/backend/src/db.ts'
import {readReport} from '../../projects/yaarian/services/backend/src/staff/report.ts'
import {lift} from '../../projects/yaarian/services/backend/src/staff/decide.ts'
import assert from 'node:assert/strict'
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_e6r2_test')
assert.equal(new URL(readConfig().DATABASE_URL).hostname,'127.0.0.1')
const url=await testDatabaseUrl()
const pool=new pg.Pool({connectionString:url.href,max:3,connectionTimeoutMillis:2000,statement_timeout:3000})
const q=(sql,values=[])=>pool.query(sql,values)
const id=c=>'acct_'+c.repeat(24)
const [reader,d,sender,b,late]=['a','d','s','b','z'].map(id)
const report='rpt_'+'r'.repeat(24)
const insert="insert into accounts(id,handle,terms_version,declared_adult) values($1,$1,'2026-12-16',true)"
try {
 await migrate(pool)
 for (const key of [reader,d,sender,b]) await q(insert,[key])
 await q("insert into friendships(id,account_a,account_b,since) values('f',$1,$2,now()-interval '40 days')",[reader,d])
 await q("update accounts set status='closed',line_id=gen_random_uuid(),closed_at=now()-interval '29 days' where id=$1",[d])
 await q("insert into reports(id,reporter,target,context,category,text,created_at,retain_until) values($1,$2,$3,'profile','spam','sample',now()-interval '29 days',now()+interval '1 day')",[report,sender,d])
 const open=async()=> (await readReport(pool,{staff:'s1',account:reader},report)).answer
 console.log('staff before',await open())
 await q("delete from consent_owners where friendship_id='f'")
 await q("delete from pair_notice where friendship_id='f'")
 await q("delete from friendships where id='f'")
 console.log('staff after',await open())
 const registration=await pool.connect()
 try {
  await registration.query('begin')
  await registration.query(insert,[late])
  const snap=(await q("select clock_timestamp()::text as t, exists(select from accounts where id=$1) as present",[late])).rows[0]
  await registration.query('commit')
  console.log('present in snapshot',snap.present,'created after snapshot',(await q('select created_at > $1::timestamptz as later from accounts where id=$2',[snap.t,late])).rows[0].later)
 } finally {registration.release()}
 await q("update accounts set status='suspended' where id=$1",[b])
 // A backup with a suspension, followed by lift (not in journal), then replacement.
 // Use the barred branch with no 038 for a replacement per section 2.
 console.log('lift without 038',(await lift({pool} as any,'s1',b)).answer,(await q('select status from accounts where id=$1',[b])).rows[0].status)
 await q("update accounts set status='suspended' where id=$1",[b])
 await q("insert into account_erasures(account_id,asked_at,due_at) values($1,now(),now()+interval '720 hours')",[b])
 console.log('lift with 038',(await lift({pool} as any,'s1',b)).answer,(await q('select status from accounts where id=$1',[b])).rows[0].status)
 await q("insert into account_erasures(account_id,asked_at,due_at,sign_in_hash,sign_in_kept_until) select id,now(),now()+interval '720 hours',repeat('a',63)||left(handle,0)||right(handle,1),now()+interval '24 hours' from accounts where id<>$1",[b])
 await q('analyze account_erasures')
 await q('update account_erasures set sign_in_hash=null,sign_in_kept_until=null')
 console.log('synthetic receipt sampled after clearing',(await q("select coalesce(histogram_bounds::text like '%'||repeat('a',63)||'%',false) as sampled from pg_stats where tablename='account_erasures' and attname='sign_in_hash'")).rows[0].sampled)
} finally {await pool.end()}
