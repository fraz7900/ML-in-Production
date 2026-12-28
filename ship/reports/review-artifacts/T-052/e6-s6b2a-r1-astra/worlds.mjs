import {setup} from "./common.mjs";
import assert from "node:assert/strict";
const {q,pool,report,tick}=await setup("world");
let seed=1920;
const pick=a=>a[(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%a.length];
async function stats(){
 const [r]=await q(`SELECT
 (SELECT count(*) FROM friendships WHERE chat_erased_at IS NULL) chats,
 (SELECT count(*) FROM messages) messages,
 (SELECT count(*) FROM friend_requests) requests,
 (SELECT count(*) FROM friendships WHERE warmed_up_at IS NOT NULL) pairs,
 (SELECT count(*) FROM pair_notice)+(SELECT count(*) FROM consent_owners) consents,
 (SELECT count(*) FROM calls) calls,
 (SELECT count(*) FROM call_participants) participants,
 (SELECT count(*) FROM accounts WHERE profile_erased_at IS NULL) profiles,
 (SELECT count(*) FROM friendships) friendships,
 (SELECT count(*) FROM accounts WHERE erased_at IS NULL) finished`);
 return r;
}
async function sample(i,line,rows){
 await q("TRUNCATE accounts,livekit_inbox CASCADE; DELETE FROM erase_line");
 if(line)await q("INSERT INTO erase_line(id,line) VALUES(1,now()-make_interval(hours=>$1))",[line]);
 let j=0;
 for(const [age,expiry,closed,hold,state='declined'] of rows){
  const n='private'+i+'_'+j++;
  await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT $1||k,$1||k,current_date,true FROM generate_series(1,2) k`,[n]);
  await q(`INSERT INTO friendships(id,account_a,account_b,since,warmed_up_at,removed_at)
    VALUES($1,$1||'1',$1||'2',now()-interval '1000h',now()-interval '950h',now()-make_interval(hours=>$2))`,[n,age]);
  await q("INSERT INTO messages(id,friendship_id,sender,text,sent_at) VALUES($1,$1,$1||'1','secret',now()-interval '900h')",[n]);
  await q(`INSERT INTO friend_requests(id,sender,recipient,intro_prompt_id,status,created_at,expires_at)
   VALUES ($1,$1||'1',$1||'2','new_here','declined',now()-interval '900h',now()-make_interval(hours=>$2))`,[n,expiry]);
  await q(`INSERT INTO calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at)
   VALUES ($1,$1,$1||'1',$1||'2',$2,now()-interval '900h',now()-interval '899h')`,[n,state]);
  await q("INSERT INTO call_participants SELECT id,caller,'secret'||id FROM calls WHERE id=$1",[n]);
  if(hold==='inbox')await q("INSERT INTO livekit_inbox(event_id,kind,event_created_at,room_name,room_sid) VALUES($1,'room_started',1,$1,'private')",[n]);
  else if(hold==='provision')await q("INSERT INTO room_provisioning(call_id,nonce,kind,state) VALUES($1,$1,'repair','released')",[n]);
  else if(hold)await q("INSERT INTO room_cleanup(call_id,created_at) VALUES($1,now()-make_interval(mins=>$2))",[n,hold]);
  if(closed)await q("UPDATE accounts SET status='closed',line_id=gen_random_uuid(),closed_at=now()-make_interval(hours=>$2) WHERE id=$1||'1'",[n,closed]);
 }
 const before=await stats(), dry=await report("dry-run","off");
 assert.deepEqual(await stats(),before);
 const words=[await tick(),await tick(),await tick()];
 const after=await stats();
 const gone=Object.fromEntries(Object.keys(before).map(k=>[k,before[k]-after[k]]));
 if(!line){assert.equal(dry.code,1);assert(Object.values(gone).every(x=>!x));console.log({i,line,dry,words,gone});return}
 assert.equal(dry.code,0);
 const nums=dry.lines.map(l=>[...l.matchAll(/\w+=(\d+)(?= |$)/g)].map(m=>Number(m[1])));
 const said={chats:nums[0][0],messages:nums[0][1],requests:nums[3][0],pairs:nums[4][0],consents:nums[4][1],calls:nums[5][0],participants:nums[5][1],profiles:nums[6][0],friendships:nums[7][0],finished:nums[8][0]};
 const diff=Object.keys(gone).filter(k=>k==='friendships'||k==='finished'?gone[k]<said[k]||gone[k]>said[k]+nums[k==='finished'?8:7][1]:gone[k]!==said[k]);
 console.log(JSON.stringify({i,line,rows,words,dry,gone,diff}));
 return diff;
}
try{
 await sample('ahead',73,[[55,55,0,0]]);
 await sample('behind',12,[[101,100,700,0]]);
 await sample('missing',0,[[101,100,700,0]]);
 await sample('room',48,[[101,100,0,59]]);
 await sample('pending',48,[[101,100,0,'inbox'],[101,100,0,'provision']]);
 await sample('active',48,[[101,100,0,0,'ringing']]);
 const counts={};
 for(let i=0;i<100;i++){
 const line=pick([25,48,48,52,70,71,73,120,20]);
 const diff=await sample(i,line,Array.from({length:pick([1,2,3,4,5])},()=>[pick([10,47,49,54,61,105]),pick([10,47,50,60,100]),pick([0,0,0,670,680,700,730]),pick([0,0,0,59,65,'inbox',0])]));
 const k=(line>72||line<24?'wait ':'moving ')+(diff.join(' ')||'match'); counts[k]=(counts[k]||0)+1;
 }
 console.log(counts);
}finally{await pool.end()}
