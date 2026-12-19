import {expect,it} from 'vitest';
import {isolatedDatabase} from '../old/src/test-db.js';
import {migrate} from './db.js';
import {retryRoomCleanup} from './rooms/media.js';
import {buildApp} from './app.js';
it('R2 migrates 007 provisioning, legacy and cleanup-only records and reconciles after restart',async()=>{
 const db=await isolatedDatabase(), {pool}=db;
 let room:string|null=null;
 const media={probe:async(id:string)=>id==='normal'&&room?{nonce:room}:null,occupied:async()=>false,open:async()=>{},close:async(id:string)=>{if(id==='normal')room=null}};
 try{
  await pool.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES ('a','aa',current_date,true),('b','bb',current_date,true);
    INSERT INTO friendships(id,account_a,account_b,since) VALUES ('f','a','b',now());
    INSERT INTO calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at) SELECT k,'f','a','b','ended',now(),now() FROM unnest(ARRAY['legacy','normal','only']) k;
    INSERT INTO room_cleanup(call_id) SELECT id FROM calls;
    INSERT INTO room_provisioning(call_id,nonce,kind) VALUES ('legacy','legacy:legacy','accept'),('normal','marker','repair');`);
  await migrate(pool); await migrate(pool);
  const list=async()=> (await pool.query('SELECT call_id,nonce,provisioning_state,status FROM room_reconciliation ORDER BY call_id')).rows;
  console.log(await list());
  expect((await list()).map(r=>[r.nonce,r.provisioning_state,r.status])).toEqual([['legacy:legacy','ambiguous','cleanup_awaiting_create'],['marker','ambiguous','cleanup_awaiting_create'],[null,null,'cleanup_pending']]);
  await retryRoomCleanup({...db,media,warnRoomCleanup:()=>{}});
  expect((await list()).map(r=>r.call_id)).toEqual(['legacy','normal']);
  room='marker';
  await pool.query("UPDATE room_provisioning SET state='released', released_at=now() WHERE call_id='legacy'");
  await pool.query("UPDATE room_cleanup SET retry_at=now()");
  const restarted=buildApp({...db,media,maintenance:true});
  try{await restarted.ready();await expect.poll(list,{timeout:4000}).toEqual([]);expect(room).toBeNull()}finally{await restarted.close()}
 }finally{await db.close()}
},15000);
