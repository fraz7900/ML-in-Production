import assert from "node:assert/strict"
import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts"
import {createEraseLoop} from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts"
assert.equal(process.env.YAARIAN_TEST_DATABASE,"yaarian_t052s6ba_test")
const suite=await isolatedDatabase()
const {pool}=suite
const sql=(text,values=[])=>pool.query(text,values)
try {
 console.log((await sql("select current_database(),current_schema(),version()")).rows)
 const queries=[]
 const capture={connect:pool.connect.bind(pool),query:async(text,values)=>{queries.push({text,values});return {rows:[]}}}
 const loop=createEraseLoop({pool:capture,mode:"all",warn:word=>console.log(word)})
 await loop.tick()
 await loop.close()
 assert.equal(queries.length,8)
 const names=["late","chat","request","consent","call","profile","bare","stamp"]
 async function measure(label){
  await sql("ANALYZE accounts; ANALYZE account_erasures; ANALYZE friendships; ANALYZE friend_requests")
  let sum=0
  for(const [i,{text,values}] of queries.entries()){
   const plan=(await sql("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) "+text,values)).rows[0]["QUERY PLAN"][0]
   console.log(label,names[i],text,values,JSON.stringify(plan))
   console.log("TIME",label,names[i],plan["Execution Time"],plan["Planning Time"],plan.Plan["Shared Hit Blocks"],plan.Plan["Actual Rows"])
   sum+=plan["Execution Time"]
  }
  console.log("TOTAL",label,sum)
 }
 await sql(`INSERT INTO accounts(id,handle,terms_version,declared_adult)
 SELECT id,id,current_date,true FROM (SELECT 'a'||(100000+g) id FROM generate_series(1,20000) g) t;
 INSERT INTO friendships(id,account_a,account_b,since,warmed_up_at)
 SELECT 'f'||(100000+g),'a'||(100000+g),'a'||(105000+g),now()-interval '60 days',now()-interval '50 days' FROM generate_series(1,5000) g
 UNION ALL SELECT 'f'||(105000+g),'a'||(105001+(g-1)%10000),'a'||(115001+(g-1)/10000),now()-interval '60 days',now()-interval '50 days' FROM generate_series(1,45000) g;
 INSERT INTO friend_requests(id,sender,recipient,intro_prompt_id,status,created_at,expires_at)
 SELECT 'r'||(100000+g),'a'||(100000+g),'a'||(100001+g%20000),'new_here','declined',now()-interval '1 day',now()+interval '13 days' FROM generate_series(1,20000) g`)
 await measure("idle")
 await sql(`UPDATE friend_requests SET created_at=now()-interval '40 days',expires_at=now()-interval '26 days' WHERE id<='r105000';
 UPDATE accounts SET status='closed',line_id=gen_random_uuid(),closed_at=now()-interval '700 hours' WHERE id<='a102500';
 UPDATE accounts SET status='suspended' WHERE id>'a102500' AND id<='a105000';
 INSERT INTO account_erasures(account_id,asked_at,due_at) SELECT id,now()-interval '700 hours',now()+interval '20 hours' FROM accounts WHERE status='suspended';
 UPDATE accounts SET terms_version=NULL,languages='{}',declared_adult=false,receive_calls=false,practice_requests=false,call_settings_revision=1,profile_erased_at=now() WHERE id<='a102500'`)
 await measure("due")
}finally{await suite.close();console.log("schema dropped")}
