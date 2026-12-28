import assert from "node:assert/strict"
import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts"
import {createAppPool} from "../../projects/yaarian/services/backend/src/app.ts"
import {createEraseLoop} from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts"
import {allQueues} from "../../projects/yaarian/services/backend/src/safety/erase/all-queues.ts"
import {eraseRequestStep} from "../../projects/yaarian/services/backend/src/safety/erase/request-step.ts"
assert.equal(process.env.YAARIAN_TEST_DATABASE,"yaarian_t052s6ba_test")
const suite=await isolatedDatabase()
const {pool}=suite, second=createAppPool(suite.config.DATABASE_URL)
const sql=async(text,values=[])=> (await pool.query(text,values)).rows
try{
 await sql(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT 'a'||g,'a'||g,current_date,true FROM generate_series(1,4) g;
 INSERT INTO friend_requests(id,sender,recipient,intro_prompt_id,status,created_at,expires_at)
 SELECT 'r'||(1000+g),'a1','a2','new_here','declined',now()-interval '50 days',date_trunc('day',now())-interval '36 days'+interval '123456 microseconds' FROM generate_series(1,502) g`)
 const q=allQueues(pool,{consentEra:1,limit:500,failed:()=>assert.fail()})[0]
 const first=await q.list(undefined),next=await q.list(first.at(-1))
 assert.equal(first.length,500);assert.match(first[499].ended,/123456Z$/)
 assert.deepEqual(next.slice(0,3).map(x=>x.id),['r1501','r1502','r1001'])
 assert.equal(await eraseRequestStep(pool,"no such id"),"nothing_due")
 assert.equal(await eraseRequestStep(pool,"r1502"),"erased")
 assert.equal(await eraseRequestStep(pool),"erased")
 assert.deepEqual(await sql("select min(id),max(id) from friend_requests"),[{min:"r1002",max:"r1501"}])
 console.log("502 tied requests, pagination, wrap, missing, targeted, default OK")
 await sql(`UPDATE accounts SET status='closed',line_id=gen_random_uuid(),closed_at=now()-interval '700 hours' WHERE id='a1';
 INSERT INTO friendships(id,account_a,account_b,since,warmed_up_at) SELECT 'f'||g,'a1','a'||g,now()-interval '60 days',now()-interval '55 days' FROM generate_series(2,4) g;
 INSERT INTO messages(id,friendship_id,sender,text,sent_at) SELECT 'm'||g,'f2','a1','msg',now()-interval '40 days' FROM generate_series(1,501) g;
 INSERT INTO calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at) SELECT 'c'||g,'f3','a1','a3','declined',now()-interval '40 days',now()-interval '40 days' FROM generate_series(1,51) g`)
 const words=[],options={mode:'all',consentEra:1,warn:w=>words.push(w),pause:async()=>{}}
 const hit=Promise.withResolvers(),release=Promise.withResolvers()
 let count=0,after=false
 const tapped={query:pool.query.bind(pool),connect:async()=>{
  const client=await pool.connect()
  return Object.create(client,{release:{value:e=>client.release(e)},query:{writable:true,value:async(...args)=>{
   const text=args[0].text??args[0]
   const result=await client.query(...args)
   if(text.includes("DELETE FROM messages"))after=true
   if(after&&text==='COMMIT'){
    count++;hit.resolve();await release.promise;throw Error("Query read timeout")
   }
   return result
  }}})
 }}
 const a=createEraseLoop({...options,pool:tapped}),b=createEraseLoop({...options,pool:second})
 const tick=a.tick()
 await Promise.race([hit.promise,tick.then(()=>assert.fail("COMMIT not reached"))])
 assert.equal(a.tick(),tick)
 let closed=false
 const closing=a.close().then(()=>closed=true)
 try{
  assert.equal((await sql("select count(*)::int n from messages"))[0].n,1)
  assert.equal(closed,false)
  console.log("committed 500, close pending, overlapping tick joined")
 }finally{release.resolve()}
 await Promise.all([tick,closing]);assert.equal(count,1);assert.ok(words.includes("erase_failed"))
 const c=createEraseLoop({...options,pool})
 for(let i=0;i<6;i++){
  await Promise.all([b.tick(),c.tick()])
  if((await sql("select erased_at from accounts where id='a1'"))[0].erased_at)break
 }
 await Promise.all([b.close(),c.close()])
 assert.deepEqual(await sql(`select erased_at is not null as done,(select count(*)::int from friendships) f,
 (select count(*)::int from calls) c,(select count(*)::int from friend_requests) r,
 (select count(*)::int from messages) m from accounts where id='a1'`),[{done:true,f:0,c:0,r:0,m:0}])
 console.log("two independent pools after stop and lost COMMIT reply OK",words)
}finally{await second.end();await suite.close()}
