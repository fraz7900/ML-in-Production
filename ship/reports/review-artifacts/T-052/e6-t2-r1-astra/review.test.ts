import {afterAll,beforeAll,it,expect,vi} from 'vitest'
import {Client} from 'pg'
import {randomBytes,createHash} from 'node:crypto'
import {newOpaqueId,CALL_VIEW_HEADER,CALL_VIEW_HEADER_VALUE} from '@yaarian/shared'
import {buildApp} from './head/src/app'
import {buildApp as baseApp} from './base/src/app'
import {RateLimiter} from './head/src/limits'
import {RateLimiter as OldRate} from './base/src/limits'
import {isolatedDatabase} from './head/src/test-db'
import {callPeople} from './head/src/test-call-ends'
import {idleMedia} from './head/src/pair-lock-harness'
import {callKnownSql,dueForChatEraseSql,endedAtSql,eraseLineSql} from './head/src/safety/erase/ended'
import {expireRingingCalls} from './head/src/calls/routes'
import {expireRingingCalls as oldSweep} from './base/src/calls/routes'
import {Delivery} from './head/src/delivery'
let s, app, base, p, q, failClose=false, hits=0, repair=false, probes=0
const media={...idleMedia,close:async()=>{hits++; if(failClose) throw Error('held')},
 open:async()=>{hits++;return 'RM_test'},probe:async(id)=>{
 hits++
 if(repair && ++probes===1)return null
 return (await q('select room_sid as sid,room_nonce as nonce from calls where id=$1',[id])).rows[0]
}}
beforeAll(async()=>{
 vi.spyOn(Delivery.prototype,'event')
 for(const ctor of [RateLimiter,OldRate])vi.spyOn(ctor.prototype,'check').mockResolvedValue()
 s=await isolatedDatabase()
 q=s.pool.query.bind(s.pool)
 const opts={...s,media,config:{...s.config,FRIEND_CALLS_ENABLED:true,CALL_RING_TIMEOUT_SECONDS:90}}
 app=buildApp(opts);base=baseApp(opts);p=callPeople(app,s.pool)
})
afterAll(async()=>{await base?.close();await app?.close();await s?.close()})
const knock=async(a,by,id,op,header='')=>{
 const path='/v1/calls/'+id
 const res=await a.inject({url:path+(op==='read'?'':op==='token'?'/token':'/actions'),method:op==='read'?'GET':'POST',
 headers:{authorization:'Bearer '+by.sessionToken,...(header?{[CALL_VIEW_HEADER]:header}:{})},
 ...(['read','token'].includes(op)?{}:{payload:{callId:id,action:op}})})
 const {date,...rest}=res.headers
 return [res.statusCode,op==='token'&&res.statusCode===200?'minted':res.body,rest]
}
const age=(c,h)=>q("update friendships set removed_at=clock_timestamp()-make_interval(hours=>$2) where id=$1",[c.friendshipId,h])
const hang=async()=>{const c=await p.friendCall('accepted');expect((await p.action(c.caller,c.id,'end')).statusCode).toBe(200);return c}
const ops=['read','token','accept','end','cancel','decline']
it('open and recent compared to base, old compared to random',async()=>{
 let before=0,after=0
 for(const state of ['ringing','accepted','ended','blocked','pending']){
 const c=state==='ended'?await hang():await p.friendCall(state==='ringing'?state:'accepted')
 const sessionToken='yr1_'+randomBytes(32).toString('base64url')
 await q("insert into sessions values ($1,$2,now()+interval '1 day')",[createHash('sha256').update(sessionToken).digest('hex'),c.callee.accountId])
 const sides=[c.caller,c.callee,{...c.callee,sessionToken}]
 failClose=state==='pending'
 if(['blocked','pending'].includes(state)){
 const block=await p.block(c.caller,c.callee)
 expect([204,503]).toContain(block.statusCode)
 expect((await q('select * from room_cleanup where call_id=$1',[c.id])).rowCount).toBe(+failClose)
 }
 for(const h of [0,47,49]){
 if(h)await age(c,h)
 const start=hits
 const snapshot=()=>q('select to_jsonb(c) as c,(select jsonb_agg(cp) from call_participants cp where call_id=c.id) as parts,(select jsonb_agg(rc) from room_cleanup rc where call_id=c.id) as cleanup from calls c where id=$1',[c.id]).then(r=>r.rows)
 const initial=await snapshot()
 for(const side of sides)for(const header of ['', '1',CALL_VIEW_HEADER_VALUE])for(const op of ops){
 if(h!==49 && ((state==='ringing'&&!['read','token','end'].includes(op))||(state==='accepted'&&op==='end')))continue
 const actual=await knock(app,side,c.id,op,header)
 const control=h===49?await knock(app,side,newOpaqueId('call'),op,header):await knock(base,side,c.id,op,header)
 expect(actual,[state,h,header,op].join('-')).toEqual(control)
 if(h===49){expect(actual[0]).toBe(404);after++}else{
 expect(actual[0]).not.toBe(500)
 if(state==='pending'&&op==='end')expect(actual[0]).toBe(503)
 if(state==='blocked'&&op==='end')expect(actual[0]).toBe(200)
 before++}
 }
 if(h===49){expect(hits).toBe(start);expect(await snapshot()).toEqual(initial)}
 }
 failClose=false
 }
 console.log('comparisons',before,after)
},60000)
it('all reachable combinations of multiple causes in a SQL model',async()=>{
 const sql=`WITH times(t) AS (values(null::timestamptz),(now()-interval '49h'),(now()-interval '48h'),(now()-interval '47h')),
 factors as (select r.t removed,cl.t closed,b.t barred,e.t asked,own.t myclosed,l.t cutoff from times r,times cl,times b,times e,times own,times l)
 select count(*) cases, count(*) filter(where known is distinct from (report is true)) mismatch, count(*) filter(where report is null) null_reports,
 count(*) filter(where known and due and myclosed is null) bad, count(*) filter(where due and known) raw,
 count(*) filter(where known is distinct from (nonfriend or (removed is null and closed is null and barred is null and asked is null)
 or (cutoff is not null and (removed is null or removed>=cutoff) and (closed is null or closed>=cutoff)
 and (barred is null or barred>=cutoff) and (asked is null or asked>=cutoff)))) independent
 from factors z cross join lateral (
 with accounts(id,closed_at,barred_at) as (values (1,z.myclosed,null::timestamptz),(2,z.closed,z.barred)),
 account_erasures(account_id,asked_at) as (values(2,z.asked)), erase_line(id,line) as (select 1,z.cutoff where z.cutoff is not null),
 friendships(id,removed_at,account_a,account_b) as (values(3,z.removed,1,2)),
 calls(id,kind,caller,callee,friendship_id) as (values (4,'friend',1,2,3),(5,'friend',2,1,3),(6,'practice',1,2,null),(7,'open',2,1,null))
 select ${callKnownSql('c','1')} known, (f.id is null or ${endedAtSql('f','2')} is null or ${endedAtSql('f','2')}>=${eraseLineSql}) report,
 c.kind<>'friend' nonfriend, f.id is not null and ${dueForChatEraseSql('f')} due from calls c left join friendships f on f.id=c.friendship_id
 ) decisions`
 const r=(await q(sql)).rows[0];console.log('model',r)
 expect([r.cases,r.mismatch,r.bad,r.independent]).toEqual(['16384','0','0','0'])
 const c=await hang()
 for(const who of [c.caller,c.callee])expect((await p.send('DELETE','/v1/account',who)).statusCode).toBe(200)
 await q("update accounts set closed_at=now()-interval '50h' where id=any($1)",[[c.caller.accountId,c.callee.accountId]])
 for(const who of [c.caller,c.callee]){
 expect((await q('select '+callKnownSql('c','$2')+' as k from calls c where c.id=$1',[c.id,who.accountId])).rows[0].k).toBe(false)
 expect((await knock(app,who,c.id,'read'))[0]).toBe(401)}
})
it('unchanged sweep exposes an expired hint for a stranded ring',async()=>{
 for(const sweep of [oldSweep,expireRingingCalls]){
 const c=await p.friendCall('ringing')
 await ringSent(c)
 const holder=await s.pool.connect()
 try{
 await holder.query('BEGIN')
 await holder.query('SELECT id FROM calls WHERE id=$1 FOR UPDATE',[c.id])
 expect((await p.block(c.caller,c.callee)).statusCode).toBe(204)
 }finally{await holder.query('ROLLBACK');holder.release()}
 await q("update friendships set since=since-interval '49h', removed_at=removed_at-interval '49h' where id=$1",[c.friendshipId])
 await q("update calls set created_at=created_at-interval '49h',ring_expires_at=ring_expires_at-interval '49h' where id=$1",[c.id])
 expect((await q('select state from calls where id=$1',[c.id])).rows[0].state).toBe('ringing')
 expect((await knock(app,c.callee,c.id,'read'))[0]).toBe(404)
 const frames=[],sent=[]
 const d=new Delivery({standard:async (account,payload)=>sent.push({account,payload}),voip:async()=>{}})
 for(const side of [c.caller,c.callee])d.subscribe(side.accountId,async serialize=>frames.push(JSON.parse(serialize('yaarian.v1'))))
 await sweep({...s,config:{...s.config,FRIEND_CALLS_ENABLED:true},delivery:d,media,warnRoomCleanup:()=>{}})
 await vi.waitFor(()=>expect(frames.filter(e=>e.callId===c.id&&e.type==='call.expired')).toHaveLength(2))
 await vi.waitFor(()=>expect(sent.some(({account,payload:e})=>account===c.callee.accountId&&e.kind==='call.missed'&&e.friendshipId===c.friendshipId)).toBe(true))
 console.log('sweep',sweep===oldSweep?'base':'head','two call.expired frames and call.missed')
 }
},60000)
async function ringSent(c){
 await vi.waitFor(()=>expect(Delivery.prototype.event.mock.calls.some(([,e])=>e.type==='call.ringing'&&e.call.id===c.id)).toBe(true),{timeout:6000,interval:10})
}
it('line and deletion races on independent connections',async()=>{
 const other=await s.pool.connect()
 const raw=Client.prototype.query
 const seen={}
 let hook
 Client.prototype.query=function(...args){
 const sql=args[0]?.text??args[0]
 if(this!==other && hook && typeof sql==='string' && hook.matches(sql)){
 const work=hook.run
 hook=null
 return work(this.processID).then(()=>raw.apply(this,args))
 }
 return raw.apply(this,args)
 }
 const ids=(await other.query('select pg_backend_pid() as pid')).rows[0]
 try{
 for(const mode of ['line','delete','both'])for(const op of ['end','accept','token','terminal','fallback','prepare','repair']){
 for(const lock of (['terminal','fallback'].includes(op)?[0]:[1,2,3,4])){
 await q("update erase_line set line=now()-interval '48h'")
 const c=op==='terminal'?await hang():await p.friendCall(['accept','prepare'].includes(op)?'ringing':'accepted')
 if(['accept','prepare'].includes(op))await ringSent(c)
 if(op==='terminal')await age(c,47)
 repair=op==='repair';probes=0
 let n=0,phase=0,reached=false
 const skip=op==='prepare'?4:op==='repair'?8:0
 hook={matches:(sql)=>{
 if(op==='fallback' && sql.includes('AND (NOT $2::boolean') && !phase)return true
 if(!lock)return sql.includes("AND state IN ('ended','expired','declined','cancelled') FOR UPDATE")
 if(sql.includes('pg_advisory_xact_lock_shared(')||sql.includes('FROM calls WHERE id = $1 AND (NOT $2::boolean'))return ++n===lock+skip
 return false
 },run:async(pid)=>{
 expect(pid).not.toBe(ids.pid)
 if(op==='fallback'&&!phase){
 phase++
 await other.query("update calls set state='ended' where id=$1",[c.id])
 hook=fallbackHook
 return
 }
 reached=true
 await other.query('BEGIN')
 try{
 await other.query("update friendships set removed_at=now()-interval '47h' where id=$1",[c.friendshipId])
 if(mode!=='delete')await other.query("update erase_line set line=now()-interval '46h'")
 if(mode!=='line'){
 await other.query('delete from call_participants where call_id=$1',[c.id])
 await other.query('delete from calls where id=$1',[c.id])
 }
 await other.query('COMMIT')
 }catch(e){console.error(e);await other.query('ROLLBACK');throw e}
 }}
 const fallbackHook=hook
 const by=['accept','prepare'].includes(op)?c.callee:c.caller
 const action=by===c.callee?'accept':op==='repair'||op==='token'?'token':'end'
 const [status,body]=await knock(app,by,c.id,action)
 hook=null;repair=false
 const label=[mode,op,lock,n,status].join('-')
 console.log('race',label)
 expect(reached,label).toBe(true)
 if(op==='repair')expect(probes,label).toBe(2)
 if(op==='fallback')expect(phase,label).toBe(1)
 if(mode!=='line')expect([status,body],label).toEqual([404,'{"error":"not_found"}'])
 else{
 expect(status,label).not.toBe(500)
 if(action==='token')expect(status,label).not.toBe(200)
 expect((await knock(app,by,c.id,'read'))[0]).toBe(404)
 }
 seen[mode+op]=(seen[mode+op]??0)+1
 }
 }
 console.log('races',seen)
 }finally{Client.prototype.query=raw;other.release()}
},240000)

