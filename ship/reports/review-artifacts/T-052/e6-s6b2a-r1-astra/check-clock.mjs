import {setup} from "./common.mjs";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
const {pool,q,report,schema}=await setup("clockcheck");
const holder=await pool.connect();
try {
 await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES ('a','a',current_date,true),('b','b',current_date,true);
 INSERT INTO friendships(id,account_a,account_b,since,removed_at)
 VALUES ('private','a','b',now()-interval '200h',now()-interval '60h'+interval '1 second');
 INSERT INTO friend_requests(id,sender,recipient,intro_prompt_id,status,created_at,expires_at)
 VALUES ('p','a','b','new_here','declined',now()-interval '400h',now()-interval '60h'+interval '2 seconds')`);
 await holder.query("BEGIN");
 await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");
 const result=report("check","chats");
 await sleep(300);
 const waits=await holder.query("SELECT wait_event_type FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1 AND wait_event_type='Lock'",[schema]);
 await sleep(2000);
 await holder.query("ROLLBACK");
 console.log(waits.rows,await result,await q("SELECT removed_at,expires_at FROM friendships CROSS JOIN friend_requests"),await report("check","chats"));
 assert.equal(waits.rowCount,1);
} finally {await holder.query("ROLLBACK");holder.release();await pool.end()}
