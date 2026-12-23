import assert from 'node:assert/strict';
import {setImmediate as turn,setTimeout as delay} from "node:timers/promises";
import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts";
import {buildApp,createAppPool} from "../../projects/yaarian/services/backend/src/app.ts";
import {startMustEnd,mustEndPasses} from "../../projects/yaarian/services/backend/src/calls/must-end.ts";
import {idleMedia} from "../../projects/yaarian/services/backend/src/pair-lock-harness.ts";
import {callPeople} from "../../projects/yaarian/services/backend/src/test-call-ends.ts";
import {createOccupancy} from "../../projects/yaarian/services/backend/src/rooms/occupancy.ts";
import {processInboxEvent} from "../../projects/yaarian/services/backend/src/rooms/join-check.ts";
import {retryRoomCleanup} from "../../projects/yaarian/services/backend/src/rooms/media.ts";
import {Delivery} from "../../projects/yaarian/services/backend/src/delivery.ts";
process.env.NODE_ENV="test";
const suite=await isolatedDatabase();
const {pool:db,config}=suite;
const pool=createAppPool(config.DATABASE_URL,3,suite.redisPrefix+"_loops");
const app=buildApp({config:{...config,CALL_RING_TIMEOUT_SECONDS:60},pool:db,redisPrefix:suite.redisPrefix,media:idleMedia});
const people=callPeople(app,db);
const services={pool,config,media:idleMedia,delivery:new Delivery(undefined),warnRoomCleanup(){}};
const real=setInterval;
try{
 let tick;
 globalThis.setInterval=(fn,ms)=>{assert.equal(ms,3000);tick=fn;return {unref(){}}};
 let n=0,errors=0;
 const barrier=Promise.withResolvers();
 const loop=startMustEnd({pool:{async query(){
   if(++n===1) throw Error("database down");
   await barrier.promise; return {rows:[]}
 }}},()=>++errors);
 tick();await turn();tick();tick();tick();await turn();
 assert.deepEqual([n,errors],[2,1]);
 let stopped=false;
 const closing=loop.close().then(()=>stopped=true);
 await turn();assert.equal(stopped,false);
 barrier.resolve();await closing;
 assert.equal(stopped,true);globalThis.setInterval=real;
 console.log("failed list retried, no overlap and close drained");
 const ring=await people.friendCall("ringing");
 await db.query("UPDATE accounts SET status='suspended' WHERE id=$1",[ring.caller.accountId]);
 const wrapped={connect:()=>db.connect(),async query(sql,args){
  const rows=await db.query(sql,args);
  assert.equal(rows.rows[0].by,ring.caller.accountId);
  await db.query("UPDATE accounts SET status=CASE WHEN id=$1 THEN 'active' ELSE 'suspended' END WHERE id IN ($1,$2)",[ring.caller.accountId,ring.callee.accountId]);
  return rows;
 }};
 await mustEndPasses({...services,pool:wrapped},new AbortController().signal)();
 assert.equal((await db.query("SELECT state FROM calls WHERE id=$1",[ring.id])).rows[0].state,"declined");
 console.log("changed person -> declined");
 await db.query("UPDATE call_kind_switches SET enabled=true WHERE kind='practice'");
 const bad=await people.practiceCall(),good=await people.practiceCall();
 await db.query("UPDATE accounts SET email_confirmed_at=now()");
 await db.query("INSERT INTO blocks VALUES ($1,$2)",[bad.caller.accountId,bad.callee.accountId]);
 await db.query("INSERT INTO call_participants (call_id,account_id,identity) VALUES ($1,$2,'p1')",[good.id,good.caller.accountId]);
 await db.query(`INSERT INTO livekit_inbox(event_id,kind,event_created_at,room_name,room_sid,identity,participant_sid)
 SELECT 'EV_1','participant_joined',floor(extract(epoch from now())),id,room_sid,'p1','PA_1' FROM calls WHERE id=$1`,[good.id]);
 const rooms=(await db.query("SELECT id AS name, room_sid AS sid,room_nonce AS metadata FROM calls WHERE state='accepted'")).rows;
 const gate=Promise.withResolvers(),entered=Promise.withResolvers();
 services.media={...idleMedia,async rooms(){return rooms},async participants(id){return id===good.id?[{identity:'p1'},{identity:'p2'}]:[]},async close(){entered.resolve();await gate.promise}};
 const occ=createOccupancy();
 for (const t of [0,9,18,27])await occ.pass(services,()=>t*1000);
 const holder=await db.connect();
 const running=[];
 try{
  await holder.query('BEGIN');
  await holder.query('SELECT 1 FROM calls WHERE id=$1 FOR UPDATE',[bad.id]);
  const cleanup=retryRoomCleanup(services);
  running.push(cleanup);
  await entered.promise;
  const other=occ.pass(services,()=>31000);
  const pass=mustEndPasses(services,new AbortController().signal)();
  running.push(other,pass);
  const started=performance.now();
  while((await db.query("SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'",[suite.redisPrefix+"_loops"])).rowCount<2){
    assert.ok(performance.now()-started<1500,"both waiters required");
    await delay(3);
  }
  assert.equal(pool.idleCount,0);
  const t=performance.now();
  assert.equal(await processInboxEvent(services,"EV_1"),"allowed");
  console.log("healthy join allowed ms",performance.now()-t);
  gate.resolve();await holder.query("ROLLBACK");
  await Promise.all([other,pass,cleanup]);
 }finally{gate.resolve();await holder.query("ROLLBACK");holder.release();await Promise.allSettled(running)}
}finally{globalThis.setInterval=real;await app.close();await pool.end();await suite.close()}
