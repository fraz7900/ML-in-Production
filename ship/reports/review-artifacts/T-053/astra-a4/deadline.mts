import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts';
import {Delivery} from '../../projects/yaarian/services/backend/src/delivery.ts';
import {suspend} from '../../projects/yaarian/services/backend/src/staff/decide.ts';
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_a4_test');
const suite=await isolatedDatabase();
const {pool}=suite;
const h=await pool.connect();
try {
  const id='acct_'+'x'.repeat(24);
  await pool.query("INSERT INTO accounts (id,handle,terms_version,declared_adult) VALUES ($1,'deadline','2026-12-16',true)",[id]);
  await h.query('BEGIN');
  const pid=(await h.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  await h.query('SELECT 1 FROM accounts WHERE id=$1 FOR UPDATE',[id]);
  const until=(await h.query("SELECT clock_timestamp()+interval '600 milliseconds' AS t")).rows[0].t;
  const pending=suspend({pool,delivery:new Delivery(undefined)},'s1',id,{reason:'review',until});
  let blocked=false;
  for(let i=0;i<40;i++){
    blocked=!!(await pool.query("SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)) AND datname=current_database() AND query LIKE 'UPDATE accounts SET status%' AND clock_timestamp()<$2",[pid,until])).rowCount;
    if(blocked) break;
    await delay(5);
  }
  await delay(750);
  const over=(await h.query("SELECT clock_timestamp()>$1 AS over,status FROM accounts WHERE id=$2",[until,id])).rows[0];
  await h.query('COMMIT');
  const result=await pending;
  const stored=(await pool.query("SELECT status, (SELECT count(*)::int FROM staff_log WHERE account_id=$1 AND at>suspended_until) AS late FROM accounts WHERE id=$1",[id])).rows[0];
  console.log({blocked,over,result,stored});
  assert.equal(blocked,true);
  assert.deepEqual(over,{over:true,status:'active'});
  assert.deepEqual([result.answer,stored.status,stored.late],['bad_end','active',0]);
} finally {await h.query('ROLLBACK'); h.release(); await suite.close()}
