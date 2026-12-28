import {it,expect} from 'vitest'
import {suite,sql,seed,pair,removed,line} from './fixture'
import {eraseCallStep} from '@src/safety/erase/call-step'
const now=()=>performance.now()
const batches=[]
async function measured(p){
 const log=[]
 const pool={connect:async()=>{
  const client=await suite.pool.connect(), original=client.query, release=client.release
  client.query=async function(config,...rest){
   const rec={text:config.text,values:config.values,t:now()}
   log.push(rec)
   try{return await original.call(client,config,...rest)}finally{rec.end=now()}
  }
  client.release=(error)=>{client.query=original;client.release=release;release.call(client,error)}
  return client
 }}
 const out=await eraseCallStep(pool,p.id)
 if(out.deleted){
  const pairLock=log.find(x=>x.text.includes('pg_advisory_xact_lock'))
  const reports=log.find(x=>x.text.startsWith('DELETE FROM calls'))
  const commit=log.at(-1)
  const held=q=>[Math.max(0,commit.t-q.end),commit.end-q.t]
  batches.push([commit.end-log[0].t,...held(pairLock),...held(reports)])
 }
 return {out,log}
}
async function plans(log){
 const db=await suite.pool.connect()
 try{
  await db.query('BEGIN')
  let keys
  for(const q of log){
   if(!/^(SELECT|DELETE)/.test(q.text))continue
   let values=q.values
   if(q.text.startsWith('DELETE'))values=[values[0],keys]
   const plan=await db.query('EXPLAIN (ANALYZE,BUFFERS,TIMING OFF) '+q.text,values)
   console.log(q.text,plan.rows.map(x=>x['QUERY PLAN']).join('\n'))
   if(q.text.includes('FOR UPDATE OF c'))keys=(await db.query(q.text,values)).rows.map(x=>x.id)
  }
 }finally{await db.query('ROLLBACK');db.release()}
}
it('one load, 21 pairs, 210000 participant rows, every target call reported',async()=>{
 const p=await pair()
 for(let k=0;k<=20;k++){
  const who=k===0?p:await pair()
  for(let i=0;i<5;i++)await seed(who,'ended',1000)
  console.log('inserted',(k+1)*5000)
 }
 await sql("INSERT INTO reports(id,reporter,target,context,category,call_id,created_at,retain_until) SELECT 'rpt_'||id,callee,caller,'call','other',id,now(),now()+interval '60 days' FROM calls WHERE friendship_id=$1",[p.id])
 await removed(p.id,49);await line(-48)
 for(const t of ['calls','call_participants','call_refs','reports','friendships','accounts','livekit_inbox','room_cleanup','room_provisioning'])await sql('ANALYZE '+t)
 const counts=async()=> (await sql('SELECT (SELECT count(*) FROM calls)::int calls,(SELECT count(*) FROM call_participants)::int participants,(SELECT count(*) FROM call_refs)::int refs,(SELECT count(*) FROM reports)::int reports,(SELECT count(*) FROM reports WHERE call_answered)::int copied')).rows[0]
 console.log('before',await counts())
 const first=await measured(p)
 console.log('first transaction',first.out,first.log.map(q=>[q.text.trim().split('\n')[0].slice(0,55),q.end-q.t]))
 expect(first.out.deleted).toBe(50)
 await plans(first.log)
 for(let i=1;i<100;i++){
   const r=await measured(p)
   expect(r.out.deleted).toBe(50)
 }
 const last=await measured(p)
 expect(last.out.status).toBe('nothing_left')
 await plans(last.log)
 console.log('ms tx, pair low/high, earliest report low/high',JSON.stringify(batches))
 const stats=[0,1,2,3,4].map(i=>{
   const a=batches.map(b=>b[i]).sort((x,y)=>x-y)
   return {min:a[0],p50:a[49],p95:a[94],max:a[99],sum:a.reduce((x,y)=>x+y)}
 })
 console.log('stats',JSON.stringify(stats))
 const after=await counts();console.log('after',after)
 expect(after).toEqual({calls:100000,participants:200000,refs:105000,reports:5000,copied:5000})
},240000)
