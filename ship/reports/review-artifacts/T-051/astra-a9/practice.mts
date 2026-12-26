// Run from projects/yaarian at cd53900f. Local test schema, fake media.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";
import { seedPracticeCall } from "../../projects/yaarian/services/backend/src/test-practice-call.ts";
import { reconcileAcceptedCalls } from "../../projects/yaarian/services/backend/src/calls/routes.ts";
import { mustEndPasses } from "../../projects/yaarian/services/backend/src/calls/must-end.ts";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.ts";
assert.equal(process.env.YAARIAN_TEST_DATABASE,"yaarian_astra_a9_test");
const db = await isolatedDatabase();
const {pool} = db;
const seen = [];
const services = { pool, config:{...db.config, FRIEND_CALLS_ENABLED:false}, delivery:new Delivery(undefined,()=>{}),
  media:{open:async(id,nonce)=>{
    seen.push((await pool.query("SELECT enabled FROM call_kind_switches WHERE kind='practice'")).rows[0].enabled);
    return "RM_"+nonce;
  }}};
try {
  const a="acct_"+"a".repeat(24), b="acct_"+"b".repeat(24);
  for (const id of [a,b]) await pool.query("INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES($1,left($1,9),now(),true)",[id]);
  const {callId} = await seedPracticeCall(pool,a,b);
  const state = async()=> (await pool.query("SELECT state,room_ready_at IS NOT NULL AS ready FROM calls WHERE id=$1",[callId])).rows[0];
  await reconcileAcceptedCalls(services);
  assert.deepEqual(seen,[]);
  await pool.query("UPDATE call_kind_switches SET enabled=true WHERE kind='practice'");
  const holder=await pool.connect();
  let pass;
  try {
    await holder.query("BEGIN");
    await holder.query("LOCK TABLE room_cleanup IN ACCESS EXCLUSIVE MODE");
    pass=reconcileAcceptedCalls(services);
    let waiting=false;
    for(let n=0;n<150&&!waiting;n++){
      await delay(10);
      waiting=(await pool.query("SELECT 1 FROM pg_locks WHERE relation='room_cleanup'::regclass AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND NOT granted AND mode='AccessShareLock'")).rowCount===1;
    }
    assert.ok(waiting);
    await pool.query("UPDATE call_kind_switches SET enabled=false WHERE kind='practice'");
    assert.equal((await pool.query("SELECT * FROM room_provisioning")).rowCount,0);
  } finally {await holder.query("ROLLBACK");holder.release();}
  await pass;
  console.log({enabledAtOpen:seen,afterRepair:await state()});
  await mustEndPasses(services,new AbortController().signal)();
  console.log({afterSweep:await state()});
  assert.deepEqual(seen,[]);
} finally {await db.close();}
