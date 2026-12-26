import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts';
import {buildApp} from '../../projects/yaarian/services/backend/src/app.ts';
import {callPeople} from '../../projects/yaarian/services/backend/src/test-call-ends.ts';
import {idleMedia} from '../../projects/yaarian/services/backend/src/pair-lock-harness.ts';
import {Delivery} from '../../projects/yaarian/services/backend/src/delivery.ts';
import {ban,suspend,lift} from '../../projects/yaarian/services/backend/src/staff/decide.ts';
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_a4_test');
assert.equal(process.env.NODE_ENV,'test');
const suite=await isolatedDatabase();
const {pool,config,redisPrefix}=suite;
const apps=[1,2].map(()=>buildApp({config,redisPrefix,media:idleMedia}));
const svc={pool,delivery:new Delivery(undefined)};
const rule={reason:'rules'} as const;
const sockets=[];
try {
  for(const app of apps) await app.ready();
  const people=callPeople(apps[0],pool);
  const a=await people.person(), b=await people.person();
  const id=b.accountId;
  const seen=[[],[]] as string[][];
  for(const [i,app] of apps.entries()){
    const ws=await app.injectWS('/v1/events',{headers:{'sec-websocket-protocol':'yaarian.v1, '+a.sessionToken}});
    ws.on('message',data=>seen[i].push(JSON.parse(data.toString()).type));
    sockets.push(ws);
  }
  await people.askFriend(a,b);
  await delay(250);
  assert.equal((await suspend(svc,'s1',id,{...rule,until:'until_lifted'})).answer,'done');
  await delay(600);
  console.log('two servers per socket',seen);
  for(const list of seen) assert.equal(list.filter(x=>x==='friend.request.updated').length,1);
  assert.equal((await lift(svc,'s1',id)).answer,'done');
  const snapshot=async()=> (await pool.query('SELECT status,(SELECT count(*) FROM staff_log WHERE account_id=$1) AS n FROM accounts WHERE id=$1',[id])).rows[0];
  console.log('before errors',await snapshot());
  const hold=await pool.connect();
  try {
    await hold.query('BEGIN');
    await hold.query('LOCK TABLE staff_log IN ACCESS EXCLUSIVE MODE');
    console.log('held log',await ban(svc,'s1',id,rule));
  } finally {await hold.query('ROLLBACK'); hold.release()}
  console.log('invalid staff',await ban(svc,'invalid',id,rule),await snapshot());
  const lost={connect:async()=>{
    const db=await pool.connect();
    const proxy=Object.create(db);
    proxy.release=db.release.bind(db);
    proxy.query=async (...args)=>{
      const reply=await db.query(...args);
      if(args[0]==='COMMIT') throw new Error('simulated missing reply');
      return reply
    };
    return proxy;
  }};
  for(let i=0;i<2;i++) console.log('after real commit with simulated missing reply',await ban({...svc,pool:lost},'s1',id,rule),await snapshot());
  assert.equal((await lift(svc,'s1',id)).answer,'done');
  const h=await pool.connect();
  try {
    await h.query('BEGIN');
    const pid=(await h.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    await h.query('SELECT 1 FROM accounts WHERE id=$1 FOR UPDATE',[id]);
    const end=(await h.query("SELECT clock_timestamp()+interval '500 milliseconds' AS t")).rows[0].t;
    const pending=suspend(svc,'s2',id,{...rule,until:end});
    let blocked=false;
    for(let i=0;i<40;i++){
      blocked=!!(await pool.query('SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)) AND datname=current_database()',[pid])).rowCount;
      if(blocked) break;
      await delay(5);
    }
    await delay(700);
    await h.query('COMMIT');
    console.log('account update waited',blocked,'end passes before write',await pending,await snapshot(),
      (await pool.query("SELECT at>suspended_until AS late FROM staff_log WHERE action='suspend' ORDER BY n DESC LIMIT 1")).rows);
  } finally {await h.query('ROLLBACK'); h.release()}
} finally {
  for(const ws of sockets) ws.close();
  await delay(200);
  for(const app of apps) await app.close();
  await suite.close();
}
