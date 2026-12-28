import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts'
import {makeInvitation} from '../../projects/yaarian/services/backend/src/staff/codes.ts'
import {eraseMap} from '../../projects/yaarian/services/backend/src/safety/erase/map.ts'
import assert from 'node:assert/strict'
delete process.env.DATABASE_URL
process.env.NODE_ENV='test'
process.env.YAARIAN_TEST_DATABASE='yaarian_t052s1a_test'
const s=await isolatedDatabase(), account='acct_aaaaaaaaaaaaaaaaaaaaaaaa'
try{
 const q=(sql:string)=>s.pool.query(sql)
 await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult,line_id,status,closed_at) VALUES ('${account}','former',current_date,true,gen_random_uuid(),'closed',now()-interval '29 days');
 INSERT INTO account_erasures(account_id,asked_at,due_at) VALUES ('${account}',now()-interval '29 days',now()+interval '1 day')`)
 assert.equal((await makeInvitation({pool:s.pool} as any,'s1',{after:account,days:14})).answer,'done')
 console.log('linked at day 29',eraseMap.invitations.countBeforeFinish,(await q("select staff,after_account_id,expires_at>due_at as outlasts from invitations join account_erasures on after_account_id=account_id cross join staff_log")).rows)
 const rows=(await q(`SELECT c.relname,a.attname,format_type(a.atttypid,a.atttypmod) AS typ, a.attstattarget as target FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid WHERE n.nspname=current_schema() AND a.attnum>0 AND NOT a.attisdropped AND c.relkind IN ('r','p')`)).rows
 for(const [name,m] of Object.entries(eraseMap))for(const [cols,d,reason,word] of m.columns){
  for(const col of cols){
   const row=rows.find(r=>r.relname===name&&r.attname===col)
   assert.ok(row)
   console.log(name+'.'+col,row.typ,row.target,word??'-',d,reason)
  }
 }
 console.log((await q("select indexrelid::regclass::text,pg_get_expr(indexprs,indrelid) as expr from pg_index where indrelid in (select oid from pg_class where relnamespace=current_schema()::regnamespace) and indexprs is not null")).rows)
}finally{await s.close()}
