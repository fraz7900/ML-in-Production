import {setup} from "./common.mjs";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
const {pool,q,report,schema}=await setup("drift");
const holder=await pool.connect();
try {
 await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES ('a','a',current_date,true),('b','b',current_date,true);
 INSERT INTO friendships(id,account_a,account_b,since,removed_at)
 VALUES ('private','a','b',now()-interval '200h',now()-interval '48h'+interval '2 seconds');
 INSERT INTO messages(id,friendship_id,sender,text,sent_at) VALUES ('m','private','a','secret',now()-interval '100h')`);
 await holder.query("BEGIN");
 await holder.query("LOCK TABLE friendships IN ACCESS EXCLUSIVE MODE");
 const result=report("dry-run");
 await sleep(300);
 const waits=await holder.query("SELECT wait_event_type FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1 AND wait_event_type='Lock'",[schema]);
 await sleep(2000);
 await holder.query("ROLLBACK");
 console.log(waits.rows,await result,await q("SELECT removed_at FROM friendships"));
 assert.equal(waits.rowCount,1);
} finally {await holder.query("ROLLBACK");holder.release();await pool.end()}
