import pg from '../../projects/yaarian/node_modules/pg/lib/index.js'
import { readConfig } from '../../projects/yaarian/services/backend/src/config.ts'
import { migrate } from '../../projects/yaarian/services/backend/src/db.ts'
import { readReport } from '../../projects/yaarian/services/backend/src/staff/report.ts'
import { ban, lift, suspend } from '../../projects/yaarian/services/backend/src/staff/decide.ts'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const url = new URL(readConfig().DATABASE_URL)
assert.equal(url.hostname,'127.0.0.1')
url.pathname='/postgres'
const pool=()=>new pg.Pool({connectionString:url.href,max:1,connectionTimeoutMillis:2500,statement_timeout:120000})
const admin=pool()
const name='yaarian_astra_e6r3_test'
let made=false
try {
  await admin.query('CREATE DATABASE yaarian_astra_e6r3_test')
  made=true
  url.pathname='/'+name
  const db=pool()
  try {
    const q=(s,v=[])=>db.query(s,v)
    await migrate(db)
    await q(execFileSync('git',['show','01803ec2:projects/yaarian/services/backend/migrations/041_empty_bio_action.sql'],{encoding:'utf8'}))
    await q(`ALTER TABLE accounts ADD COLUMN barred_at timestamptz, ADD COLUMN profile_erased_at timestamptz;
      CREATE FUNCTION stamp() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.status='active' THEN NEW.barred_at:=NULL;
        ELSIF OLD.status='active' AND NEW.status IN ('suspended','banned') THEN NEW.barred_at:=clock_timestamp();
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER stamp BEFORE UPDATE OF status ON accounts FOR EACH ROW EXECUTE FUNCTION stamp();
      ALTER TABLE reports DROP CONSTRAINT reports_message_id_fkey`)
    const [a,d,s,x]=['a','d','s','x'].map(c=>'acct_'+c.repeat(24))
    for (const [id,hours] of [[a,700],[d,710],[s,710],[x,710]])
      await q("INSERT INTO accounts(id,handle,terms_version,declared_adult,created_at) VALUES ($1,$1,'2026-12-01',true,now()-$2*interval '1 hour')",[id,hours])
    const staff={pool:db}
    const state=async()=> (await q('SELECT status,barred_at::text AS start FROM accounts WHERE id=$1',[x])).rows[0]
    const ok=async p=>assert.equal((await p).answer,'done')
    await ok(suspend(staff,'s1',x,{reason:'rules',until:'until_lifted'}))
    const t=(await state()).start
    assert(t)
    await ok(suspend(staff,'s1',x,{reason:'spam',until:'until_lifted'}))
    await ok(ban(staff,'s1',x,{reason:'rules'}))
    assert.equal((await state()).start,t)
    await ok(lift(staff,'s1',x))
    assert.deepEqual(await state(),{status:'active',start:null})
    await ok(suspend(staff,'s1',x,{reason:'rules',until:'until_lifted'}))
    const t2=(await state()).start
    assert(t2 && t2!==t)
    await q("INSERT INTO account_erasures(account_id,asked_at,due_at) VALUES ($1,now(),now()+interval '720 hours')",[x])
    await ok(lift(staff,'s1',x))
    assert.deepEqual(await state(),{status:'closed',start:t2})
    console.log('trigger transitions passed')
    const r='rpt_'+'r'.repeat(24)
    await q("INSERT INTO friendships(id,account_a,account_b,since) VALUES ('f',$1,$2,now()-interval '699 hours')",[a,d])
    await q("INSERT INTO messages VALUES ('m','f',$1,'sample',now()-interval '699 hours')",[d])
    await q(`INSERT INTO reports(id,reporter,target,context,category,created_at,retain_until,message_id,evidence_text,evidence_sent_at)
      SELECT $1,$2,$3,'chat','spam',now()-interval '699 hours',now()+interval '21 hours',id,text,sent_at FROM messages`,[r,a,d])
    await q("DELETE FROM messages")
    const kept=await readReport(db,{account:a,staff:'s1'},r,{confirmed:true})
    assert.equal(kept.view.message.text.unframed,'sample')
    console.log('staff evidence after message removal passed')
    await q("INSERT INTO reports(id,reporter,target,context,category,created_at,retain_until) VALUES ($1,$2,$3,'profile','spam',now()-interval '699 hours',now()+interval '21 hours')",['rpt_'+'q'.repeat(24),s,d])
    const check=async()=> (await readReport(db,{account:a,staff:'s1'},'rpt_'+'q'.repeat(24))).answer
    // Database clock moved back three hours between the friendship and the closing.
    await q("UPDATE accounts SET status='closed',line_id=gen_random_uuid(),closed_at=now()-interval '701 hours',profile_erased_at=now() WHERE id=$1",[d])
    console.log('before',await check())
    await q('DELETE FROM consent_owners; DELETE FROM pair_notice; DELETE FROM friendships')
    const fallback=await q(`SELECT EXISTS(SELECT FROM accounts a, accounts b WHERE a.id=$1 AND b.id=ANY($2)
      AND (a.profile_erased_at IS NOT NULL OR b.profile_erased_at IS NOT NULL)
      AND (a.created_at IS NULL OR b.created_at IS NULL OR
        (a.created_at<=coalesce(b.closed_at,'infinity') AND b.created_at<=coalesce(a.closed_at,'infinity')))) AS ask`,[a,[s,d]])
    console.log('after',await check(),'third question',fallback.rows[0].ask)
  } finally {await db.end()}
} finally {
  try {
    if(made){
      await admin.query('DROP DATABASE yaarian_astra_e6r3_test')
      assert.equal((await admin.query('select from pg_database where datname=$1',[name])).rowCount,0)
      console.log('database absent')
    }
  } finally {await admin.end()}
}
