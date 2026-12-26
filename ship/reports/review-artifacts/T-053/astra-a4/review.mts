import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { isolatedDatabase } from '../../projects/yaarian/services/backend/src/test-db.ts';
import { callPeople } from '../../projects/yaarian/services/backend/src/test-call-ends.ts';
import { idleMedia } from '../../projects/yaarian/services/backend/src/pair-lock-harness.ts';
import { buildApp } from '../../projects/yaarian/services/backend/src/app.ts';
import { Delivery } from '../../projects/yaarian/services/backend/src/delivery.ts';
import { suspend, ban, lift } from '../../projects/yaarian/services/backend/src/staff/decide.ts';
import { mustEndPasses } from '../../projects/yaarian/services/backend/src/calls/must-end.ts';
import { RateLimiter } from '../../projects/yaarian/services/backend/src/limits.ts';
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_a4_test');
assert.equal(process.env.NODE_ENV,'test');
RateLimiter.prototype.check = async () => {};
const suite = await isolatedDatabase();
const {pool,config,redisPrefix} = suite;
const svc = {pool,delivery:new Delivery(undefined)};
const app = buildApp({config,redisPrefix,media:idleMedia,maintenance:true});
const people = callPeople(app,pool);
const rules = {reason:'rules',until:'until_lifted'} as const;
const status = async (id:string) => (await pool.query('SELECT status FROM accounts WHERE id=$1',[id])).rows[0].status;
try {
  await app.ready();
  assert.equal((await pool.query('SELECT current_database() AS d')).rows[0].d,'yaarian_astra_a4_test');
  await pool.query("UPDATE call_kind_switches SET enabled=true WHERE kind='practice'");
  const pass = mustEndPasses({...svc,config,media:idleMedia} as any,new AbortController().signal);
  const call = await people.practiceCall();
  const id = call.caller.accountId;
  const state = async () => (await pool.query('SELECT state FROM calls WHERE id=$1',[call.id])).rows[0].state;
  await pass();
  assert.equal(await state(),'accepted');
  const holder = await pool.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT id FROM calls WHERE id=$1 FOR UPDATE',[call.id]);
    assert.equal((await suspend(svc,'s1',id,rules)).answer,'done');
    assert.equal(await status(id),'suspended');
    const start = performance.now();
    await pass();
    console.log('pass with held call ms',Math.round(performance.now()-start));
    assert.equal((await lift(svc,'s2',id)).answer,'done');
  } finally { await holder.query('ROLLBACK'); holder.release(); }
  await pass();
  await delay(3600);
  const after = await state();
  console.log('practice after lift and fresh passes',after);
  assert.equal((await ban(svc,'s1',id,rules)).answer,'done');
  await pass();
  console.log('same call after control ban',await state());
  assert.equal(await state(),'ended');
  const a = await people.person();
  const b = await people.person();
  const fid = await people.enabled(a,b);
  const sees = async () => (await people.send('GET','/v1/friendships',a)).body.includes(fid);
  const visibility = [await sees()];
  assert.equal((await suspend(svc,'s1',b.accountId,rules)).answer,'done');
  visibility.push(await sees());
  assert.equal((await lift(svc,'s2',b.accountId)).answer,'done');
  visibility.push(await sees());
  assert.equal((await people.block(b,a)).statusCode,204);
  visibility.push(await sees());
  console.log('same friendship present before / during / after lift / after block',visibility);
  for (const barred of [true,false]) {
    const p = await people.person();
    const k = p.accountId;
    if (barred) assert.equal((await suspend(svc,'s1',k,rules)).answer,'done');
    assert.equal((await people.send('DELETE','/v1/account',p)).statusCode,200);
    const again = await suspend(svc,'s2',k,{...rules,reason:'review'});
    const banned = await ban(svc,'s2',k,rules);
    const lifted = await lift(svc,'s1',k);
    console.log('D521 deleted while barred?',barred,again.answer,banned.answer,lifted.answer,await status(k));
    assert.equal(await status(k),'closed');
  }
  const q = await people.person();
  const listener = await pool.connect();
  let decisions = 0;
  listener.on('notification',msg=>{if(msg.payload==='decided')decisions++});
  try {
    await listener.query('LISTEN yaarian_requests_ended');
    const start = performance.now();
    for(let i=0;i<1000;i++) {
      const reason = i%2?'review':'rules';
      assert.equal((await suspend(svc,'s1',q.accountId,{...rules,reason})).answer,'done');
    }
    await listener.query('SELECT 1');
    const lines = (await pool.query('SELECT count(*) AS n FROM staff_log WHERE account_id=$1',[q.accountId])).rows[0].n;
    console.log('1000 commits ms / notifications / lines',Math.round(performance.now()-start),decisions,lines);
  } finally { await listener.query('UNLISTEN *'); listener.release(); }
  assert.equal(after,'ended','a suspension must end the live practice call even when lifted before the retry');
} finally {await app.close(); await suite.close()}
