import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.ts";
import { buildApp } from "../../projects/yaarian/services/backend/src/app.ts";
import { mustEndPasses } from "../../projects/yaarian/services/backend/src/calls/must-end.ts";
import { suspend,lift,ban } from "../../projects/yaarian/services/backend/src/staff/decide.ts";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.ts";
assert.equal(process.env.YAARIAN_TEST_DATABASE,"yaarian_astra_a9_test");
const db=await isolatedDatabase();
const {pool}=db;
const app=buildApp(db);
const people=callPeople(app,pool);
const services={pool,config:db.config,delivery:new Delivery(undefined)};
const one=async (s,...params)=>(await pool.query(s,params)).rows[0];
const get=async id=>one("SELECT status,(SELECT count(*)::int FROM staff_log WHERE account_id=$1) AS lines FROM accounts WHERE id=$1",id);
async function waitingOnLog(work,check){
  const h=await pool.connect();
  let pending;
  try{
    await h.query("BEGIN");
    await h.query("LOCK TABLE staff_log IN SHARE MODE");
    pending=work();
    let hit;
    for(let i=0;i<80&&!hit;i++){
      await wait(5);
      hit=await one("SELECT 1 FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND relation='staff_log'::regclass AND NOT granted AND mode='RowExclusiveLock'");
    }
    assert.ok(hit);
    await check();
  }finally{await h.query("ROLLBACK");h.release();}
  return await pending;
}
try{
  await app.ready();
  const c=await people.practiceCall(),id=c.callee.accountId;
  await pool.query("UPDATE call_kind_switches SET enabled=false WHERE kind='practice'");
  assert.equal((await ban(services,"s1",id,{reason:"rules"})).answer,"done");
  assert.equal((await lift(services,"s2",id)).answer,"call_ending");
  assert.deepEqual(await get(id),{status:"banned",lines:1});
  await mustEndPasses(services,new AbortController().signal)();
  assert.equal((await one("SELECT state FROM calls WHERE id=$1",c.id)).state,"ended");
  const lifted=await waitingOnLog(()=>lift(services,"s2",id),async()=>{
    const {available}=await one("SELECT pg_try_advisory_xact_lock_shared(0,lock_seq) AS available FROM accounts WHERE id=$1",id);
    assert.equal(available,false);
  });
  assert.equal(lifted.answer,"done");
  console.log("disabled practice ended, shared account lock unavailable through lift log write");
  const other=await people.practiceCall(),who=other.caller;
  assert.equal((await ban(services,"s1",who.accountId,{reason:"rules"})).answer,"done");
  assert.equal((await people.send("DELETE","/v1/account",who)).statusCode,200);
  assert.equal((await lift(services,"s2",who.accountId)).answer,"done");
  assert.equal((await get(who.accountId)).status,"closed");
  assert.equal((await one("SELECT state FROM calls WHERE id=$1",other.id)).state,"ended");
  console.log("deleted barred account closed, call ended");
  const {until}=await one("SELECT clock_timestamp()+interval '500 milliseconds' AS until");
  const late=await waitingOnLog(()=>suspend(services,"s1",id,{reason:"rules",until}),async()=>{
    assert.equal((await one("SELECT clock_timestamp()<$1 AS before",until)).before,true);
    await wait(600);
  });
  assert.equal(late.answer,"bad_end");
  assert.deepEqual(await get(id),{status:"active",lines:2});
  console.log("staff_log wait",late);
  // Model a delay after the database has answered the final clock read, before sending COMMIT.
  const {end}=await one("SELECT clock_timestamp()+interval '400 milliseconds' AS end");
  let observed;
  const slow={connect:async()=>{
    const client=await pool.connect();
    return {release:client.release.bind(client),query:async(sql,args)=>{
      if(sql==="COMMIT"){
        await wait(500);
        observed=await one("SELECT clock_timestamp()>$1 AS over,status FROM accounts WHERE id=$2",end,id);
      }
      return client.query(sql,args);
    }};
  }};
  const result=await suspend({...services,pool:slow},"s1",id,{reason:"review",until:end});
  console.log({beforeCommit:observed,result,after:await get(id)});
  assert.deepEqual(observed,{over:true,status:"active"});
}finally{await app.close();await db.close();}
