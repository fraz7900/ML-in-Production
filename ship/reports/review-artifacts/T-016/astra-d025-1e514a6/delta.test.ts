import {expect,it} from 'vitest';
import {isolatedDatabase} from '../old/src/test-db.js';
import {migrate,transact} from './db.js';
import {createLogging} from './logging.js';
import {sendFenced,noteUncertainProvisioning} from './rooms/media.js';
import {Pool} from 'pg';

async function setup(){
 const db=await isolatedDatabase(),{pool}=db;
 await pool.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES ('a','aa',current_date,true),('b','bb',current_date,true);
 INSERT INTO friendships(id,account_a,account_b,since) VALUES ('f','a','b',now());
 INSERT INTO calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at) SELECT k,'f','a','b','ended',now(),now() FROM unnest(ARRAY['sending','released','ambiguous']) k;
 INSERT INTO room_provisioning(call_id,nonce,kind,state,started_at) SELECT id,id,'repair',id,CASE WHEN id='ambiguous' THEN now()-interval '1 day' ELSE now() END FROM calls;`);
 const list=async()=> (await pool.query('SELECT call_id,nonce,kind,state,started_at,updated_at,released_at FROM room_provisioning ORDER BY call_id')).rows;
 const before=await list();
 await migrate(pool); await migrate(pool);
 expect(await list()).toEqual(before);
 expect((await pool.query("SELECT attempts,alerted FROM room_provisioning")).rows).toEqual(Array(3).fill({attempts:0,alerted:false}));
 return db;
}
it('delta upgrade 008, age-only and count-only concurrent alerts',async()=>{
 const db=await setup(),logs:string[]=[],logger=createLogging(s=>logs.push(s));
 const note=async(id:string)=>{
   const warn=await transact(db.pool,c=>noteUncertainProvisioning(c,{config:{...db.config,ROOM_CLEANUP_ALERT_ATTEMPTS:3,ROOM_CLEANUP_ALERT_AGE_SECONDS:3600}},id));
   if(warn)logger.warnRoomCleanup();
 };
 try{
   await note("sending");await note("sending");expect(logs).toEqual([]);
   await note("ambiguous");expect(logs).toEqual(['{"error":"room_cleanup_stuck"}\n']);
   await Promise.all(Array.from({length:8},()=>note("sending")));
   await migrate(db.pool);await note("sending");await note("ambiguous");
   expect(logs).toEqual(Array(2).fill('{"error":"room_cleanup_stuck"}\n'));
   const rows=(await db.pool.query("SELECT state,attempts,alerted FROM room_provisioning ORDER BY state")).rows;
   console.log(rows);
   expect(rows).toEqual([{state:"ambiguous",attempts:2,alerted:true},{state:"released",attempts:0,alerted:false},{state:"sending",attempts:11,alerted:true}]);
 }finally{await db.close()}
});
it('delta state nonce and lock order',async()=>{
 const db=await setup(),{pool}=db;
 const sent:string[]=[];
 const media:any={open:async(id:string)=>{sent.push(id)}};
 const send=(id:string,nonce=id)=>sendFenced({pool,media},id,nonce);
 const lock="SELECT pg_try_advisory_xact_lock(hashtextextended('room_send:sending',0)) AS ok";
 const operator=await pool.connect();
 const short=new Pool({connectionString:db.config.DATABASE_URL,statement_timeout:150,max:1});
 try{
   expect(await send("released")).toBe("refused");
   expect(await send("ambiguous")).toBe("refused");
   expect(await send("sending","old")).toBe("refused");
   await operator.query('BEGIN');
   expect((await operator.query(lock)).rows[0].ok).toBe(true);
   await expect(sendFenced({pool:short,media},"sending","sending")).rejects.toMatchObject({code:"57014"});
   await operator.query("UPDATE room_provisioning SET state='released' WHERE call_id='sending'");
   const pending=send("sending");
   await new Promise(r=>setTimeout(r,120));
   await operator.query("COMMIT");
   expect(await pending).toBe("refused");
   expect(sent).toEqual([]);
   await pool.query("UPDATE room_provisioning SET state='sending' WHERE call_id='sending'");
   expect(await sendFenced({pool:short,media},"sending","sending")).toEqual({});
   expect(sent).toEqual(["sending"]);
   expect((await operator.query(lock)).rows[0].ok).toBe(true);
 }finally{await operator.query("ROLLBACK");operator.release();await short.end();await db.close()}
});
