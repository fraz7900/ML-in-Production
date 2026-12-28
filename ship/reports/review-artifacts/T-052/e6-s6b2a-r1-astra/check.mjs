import {setup} from "./common.mjs";
import {eraseProfileStep} from "../../projects/yaarian/services/backend/src/safety/erase/profile-step.ts";
import {eraseConsentStep} from "../../projects/yaarian/services/backend/src/safety/erase/consent-step.ts";
import assert from "node:assert/strict";
const {pool,q,report}=await setup("measurecheck");
try {
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult)
 SELECT 'private'||i,'secret'||i,current_date,true FROM generate_series(1,6) i;
 INSERT INTO friendships(id,account_a,account_b,since,removed_at,chat_erased_at) VALUES
 ('private1','private1','private2',now()-interval '900h',now()-interval '800h',now()),
 ('private2','private3','private4',now()-interval '900h',now()-interval '101h',null);
 INSERT INTO account_erasures(account_id,asked_at,due_at) VALUES ('private5',now()-interval '690h',now()+interval '30h');
 UPDATE accounts SET status='closed',line_id=gen_random_uuid(),closed_at=now()-interval '700h' WHERE id='private1';
 INSERT INTO friend_requests(id,sender,recipient,intro_prompt_id,status,created_at,expires_at)
 VALUES ('private3','private3','private4','new_here','declined',now()-interval '400h',now()-interval '55h');
 INSERT INTO calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at)
 SELECT 'secret'||i,'private2','private3','private4','declined',now(),now() FROM generate_series(1,3) i;
 INSERT INTO room_cleanup(call_id,created_at) VALUES ('secret1',now()-interval '60 min'),('secret2',now()-interval '59 min');
 INSERT INTO room_provisioning(call_id,nonce,kind,state,started_at) VALUES ('secret1','secret','repair','released',now()-interval '2h')`);
await eraseProfileStep(pool,'private1'); await eraseConsentStep(pool,'private1',1);
for(const mode of ['off','chats','all']){
 const out=await report("check",mode);console.log(out);
 assert.equal(out.code,1);
 assert.match(out.lines[0],/due=1 late=1 .*oldest_hours=101.0/);
 assert.deepEqual(out.lines.slice(2,8),[
 'kind=requests due=1 late=0 oldest_hours=55.0',
 'kind=consents due=1 late=1 oldest_hours=101.0',
 'kind=calls due=3 late=1 waiting_for_room=1 oldest_hours=101.0',
 'kind=profiles due=1 oldest_hours=690.0',
 'kind=friendships due=1',
 'kind=accounts due=2 late=1 oldest_hours=700.0']);
}
}finally{await pool.end()}
