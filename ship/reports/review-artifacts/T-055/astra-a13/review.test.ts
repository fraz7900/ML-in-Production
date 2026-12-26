import {beforeAll,afterAll,expect,it,vi} from 'vitest'
import {createHash} from 'node:crypto'
import {Redis} from 'ioredis'
import {buildApp} from '../../projects/yaarian/services/backend/src/app'
import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db'
import {idleMedia} from '../../projects/yaarian/services/backend/src/pair-lock-harness'
import {callPeople} from '../../projects/yaarian/services/backend/src/test-call-ends'
import {Delivery} from '../../projects/yaarian/services/backend/src/delivery'
import {preserveReport,deleteExpiredReports} from '../../projects/yaarian/services/backend/src/safety/routes'
import {buildApp as baseApp} from './old/projects/yaarian/services/backend/src/app'
import {migrate as baseMigrate} from './old/projects/yaarian/services/backend/src/db'
import {INTRO_PROMPTS as before} from './old/projects/yaarian/packages/shared/src/friends'
import {INTRO_PROMPTS,newOpaqueId} from '@yaarian/shared'
let s,app,p,old,v,redis,event,push
const log=[]
const card={languages:['en'],interests:['music']}
const marker='Bright Saffron'
const sql=async(text,...vals)=>(await s.pool.query(text,vals)).rows
const get=(a,url,client=p)=>client.send('GET','/v1/'+url,a)
const put=(a,bio?,client=p)=>client.send('PUT','/v1/me/profile',a,{...card,bio})
const ask=(a,b,q)=>p.send('POST','/v1/friend-requests',a,{to:b.accountId,introPromptId:q})
const accept=(b,id,client=p)=>client.send('POST','/v1/friend-requests/'+id+'/actions',b,{requestId:id,action:'accept'})
const list=async(a)=>(await get(a,'friendships')).json().items
const report=(a,b,context='profile',more={})=>p.send('POST','/v1/reports',a,{targetAccountId:b.accountId,category:'other',context,...more})
const pair=async()=>{const a=await p.person(),b=await p.person()
 for(const x of [a,b]) expect((await put(x,x===b?marker:'Other text')).statusCode).toBe(200)
 return [a,b]}
beforeAll(async()=>{
 expect(process.env.YAARIAN_TEST_DATABASE).toBe('yaarian_astra_a13_test')
 s=await isolatedDatabase()
 redis=new Redis(s.config.REDIS_URL)
 const opts={pool:s.pool,config:s.config,media:idleMedia,redisPrefix:s.redisPrefix,log:(l)=>log.push(l)}
 event=vi.spyOn(Delivery.prototype,'event')
 push=vi.spyOn(Delivery.prototype,'standard')
 app=buildApp(opts); await app.ready();p=callPeople(app,s.pool)
 old=baseApp(opts);await old.ready()
 v=buildApp({...opts,config:{...s.config,MIN_CLIENT_VERSION:'9.0.0'}});await v.ready()
})
afterAll(async()=>{
 await v?.close();await old?.close();await app?.close()
 redis?.disconnect();await s?.close();vi.restoreAllMocks()
})
it('visibility, too old, version policy, signout, block in each direction',async()=>{
 const [a,b]=await pair(),low=callPeople(v,s.pool)
 const url='profiles/'+b.accountId,disc='discovery?interests=music&limit=50'
 for(const path of [url,disc]) expect((await get(a,path)).body).toContain(marker)
 expect((await get(a,url,low)).json().bio).toBe(marker)
 expect((await get(b,'me/profile',low)).json().bio).toBe(marker)
 expect((await get(a,disc,low)).statusCode).toBe(403)
 expect((await put(b,null,low)).statusCode).toBe(403)
 expect((await get(undefined,url)).statusCode).toBe(401)
 const hidden=async()=>{expect((await get(a,url)).statusCode).toBe(404)
 const res=await get(a,disc);expect(res.statusCode).toBe(200)
 expect(res.json().items.map(x=>x.accountId)).not.toContain(b.accountId)}
 for(const state of ["status='banned'","status='suspended'","profile_set=false","declared_adult=false"]){
 await sql('UPDATE accounts SET '+state+' WHERE id=$1',b.accountId);await hidden()
 await sql("UPDATE accounts SET status='active',profile_set=true,declared_adult=true WHERE id=$1",b.accountId)}
 for(const [x,y] of [[a,b],[b,a]]){expect((await p.block(x,y)).statusCode).toBe(204);await hidden()
 await sql('DELETE FROM blocks WHERE blocker=$1',x.accountId)}
 expect((await p.send('DELETE','/v1/session',b)).statusCode).toBe(204);await hidden()
})
it('profile missing-key write waits behind edit, stored text and real redis expiry',async()=>{
 const [a,b]=await pair()
 const stale='🌟'.repeat(320)
 const r=await p.whileHeld(db=>db.query('UPDATE accounts SET bio=$1 WHERE id=$2',[stale,b.accountId]),()=>put(b))
 expect(r.json().bio).toBe(stale)
 expect((await sql('SELECT bio FROM accounts WHERE id=$1',b.accountId))[0].bio).toBe(stale)
 expect((await put(b,stale)).statusCode).toBe(400)
 expect((await get(a,'profiles/'+b.accountId)).json().bio).toBe(stale)
 expect((await report(a,b)).statusCode).toBe(204)
 expect((await sql('SELECT bio FROM reports WHERE target=$1',b.accountId))[0].bio).toBe(stale)
 const oldBio='🌟'.repeat(160)
 await sql('UPDATE accounts SET bio=$1 WHERE id=$2',oldBio,b.accountId)
 expect((await put(b)).json().bio).toBe(oldBio)
 const statuses=[]
 for(let i=0;i<21;i++) statuses.push((await put(b,i%2?null:marker)).statusCode)
 expect(statuses).toEqual([...Array(19).fill(200),429,429])
 expect((await put(b)).json().bio).toBe(marker)
 const key=s.redisPrefix+':limit:bioWrites:'+createHash('sha256').update(b.accountId).digest('hex')
 expect(await redis.ttl(key)).toBeGreaterThan(3500)
})
it('snapshots under uncommitted edit, preservation, clear, deletion, expiry',async()=>{
 const [a,b]=await pair()
 const client=await s.pool.connect()
 try{await client.query('BEGIN');await client.query("UPDATE accounts SET bio='Second' WHERE id=$1",[b.accountId])
 expect((await report(a,b)).statusCode).toBe(204);await client.query('COMMIT')}
 finally{await client.query('ROLLBACK');client.release()}
 const rows=()=>sql('SELECT id,bio FROM reports WHERE target=$1 ORDER BY created_at',b.accountId)
 const first=(await rows())[0];expect(first.bio).toBe(marker)
 expect(await preserveReport(s.pool,first.id)).toBe(true)
 expect((await report(a,b)).statusCode).toBe(204)
 expect((await put(b,null)).statusCode).toBe(200)
 expect((await report(a,b)).statusCode).toBe(204)
 expect((await put(b,'Last')).statusCode).toBe(200)
 expect((await p.send('DELETE','/v1/account',b)).statusCode).toBe(200)
 expect((await get(a,'profiles/'+b.accountId)).statusCode).toBe(404)
 expect((await report(a,b)).statusCode).toBe(204)
 expect((await rows()).map(r=>r.bio)).toEqual([marker,'Second',null,'Last'])
 await sql("UPDATE reports SET retain_until=now()-interval '1 day' WHERE target=$1 AND NOT preserved",b.accountId)
 expect(await deleteExpiredReports(s.pool)).toBe(3);expect(await rows()).toEqual([first])
})
it('call and chat reports, practice request and errors contain no bio',async()=>{
 const {caller:a,callee:b,id,requestId}=await p.practiceCall()
 expect((await put(b,marker)).statusCode).toBe(200)
 for(const url of ['talk-requests','talk-requests/'+requestId,'calls/'+id]){
 const r=await get(a,url);expect(r.statusCode).toBe(200);expect(r.body).not.toContain(marker)}
 expect((await report(a,b,'call',{callId:id})).statusCode).toBe(204)
 expect((await report(a,b,'chat')).statusCode).toBe(204)
 expect(await sql('SELECT bio FROM reports WHERE target=$1',b.accountId)).toEqual([{bio:null},{bio:null}])
 for(const bad of [' '+marker,marker+'@example.com',marker+' 12345678',marker+'\u0000']){
 const fail=await put(b,bad);expect(fail.statusCode).toBe(400);expect(fail.body).not.toContain(marker)}
 await sql("ALTER TABLE accounts ADD CONSTRAINT a13_denied CHECK (bio <> 'Bright Saffron bad') NOT VALID")
 const fail=await put(b,marker+' bad');expect(fail.statusCode).toBe(500);expect(fail.body).not.toContain(marker)
})
it('cross, duplicate, unknown opener, removal, hello and fresh question',async()=>{
 const [a,b]=await pair()
 const replies=await Promise.all([ask(a,b,'ask_food'),ask(b,a,'ask_day')])
 expect(replies.map(r=>r.statusCode).sort()).toEqual([201,409])
 const won=replies.find(r=>r.statusCode===201).json(),recv=won.to===a.accountId?a:b
 expect((await Promise.all([accept(recv,won.id),accept(recv,won.id)])).map(r=>r.statusCode).sort()).toEqual([200,409])
 for(const x of [a,b]){
 expect((await list(x))[0].opener).toEqual({askedBy:won.from,introPromptId:won.introPromptId})
 for(const url of ['friend-requests','friendships'])expect((await get(x,url)).body).not.toContain(marker)}
 const id=(await list(a))[0].id
 expect(await sql('SELECT warmed_up_at,(SELECT count(*)::int FROM messages WHERE friendship_id=$1) AS n FROM friendships WHERE id=$1',id)).toEqual([{warmed_up_at:null,n:0}])
 await sql("UPDATE friendships SET opener_prompt_id='future' WHERE id=$1",id)
 for(const x of [a,b]){const items=await list(x);expect(items).toHaveLength(1);expect(items[0]).not.toHaveProperty('opener')}
 await sql('UPDATE friendships SET removed_at=now() WHERE id=$1',id)
 expect((await accept(a,(await ask(b,a,'new_here')).json().id)).statusCode).toBe(200)
 expect((await list(a))[0]).not.toHaveProperty('opener')
 expect((await p.block(a,b)).statusCode).toBe(204)
 expect(await list(b)).toEqual([])
 await sql('DELETE FROM blocks WHERE blocker=$1',a.accountId)
 expect((await accept(b,(await ask(a,b,'ask_tea')).json().id)).statusCode).toBe(200)
 expect((await list(b))[0].opener).toEqual({askedBy:a.accountId,introPromptId:'ask_tea'})
 expect(event.mock.calls.length).toBeGreaterThan(0);expect(push.mock.calls.length).toBeGreaterThan(0)
 expect(JSON.stringify([event.mock.calls.map(c=>c[1]),push.mock.calls.map(c=>c[1]),log])).not.toContain(marker)
})
it('rollback on real base server with a known hello and a new question',async()=>{
 expect(before.ask_song).toBeUndefined();expect(INTRO_PROMPTS.ask_song).toBeTruthy()
 await baseMigrate(s.pool)
 const [a,b]=await pair(),c=await p.person(),prev=callPeople(old,s.pool)
 expect((await put(b,undefined,prev)).statusCode).toBe(200)
 expect((await get(a,'profiles/'+b.accountId)).json().bio).toBe(marker)
 expect((await ask(c,b,'hi_connect')).statusCode).toBe(201)
 expect((await get(b,'friend-requests',prev)).statusCode).toBe(200)
 const id=(await ask(a,b,'ask_song')).json().id
 const codes=async()=>Promise.all([a,b].map(async x=>(await get(x,'friend-requests',prev)).statusCode))
 const pending=await codes(),action=(await accept(b,id,prev)).statusCode
 const status=(await sql('SELECT status FROM friend_requests WHERE id=$1',id))[0].status
 expect((await accept(b,id)).statusCode).toBe(200)
 const accepted=await codes()
 console.log('base rollback',JSON.stringify({pending,action,status,accepted}))
 expect({pending,action,status,accepted}).toEqual({pending:[500,500],action:500,status:'pending',accepted:[500,500]})
 expect((await get(b,'friend-requests')).json().items).toHaveLength(2)
})
it('unknown request in current database versus a genuinely unknown opener',async()=>{
 const [a,b]=await pair(),c=await p.person()
 expect((await ask(c,b,'new_here')).statusCode).toBe(201)
 const id=(await ask(a,b,'ask_tea')).json().id
 await sql("UPDATE friend_requests SET intro_prompt_id='ask_festival' WHERE id=$1",id)
 expect((await get(b,'friend-requests')).statusCode).toBe(500)
 expect((await accept(b,id)).statusCode).toBe(500)
 expect((await sql('SELECT status FROM friend_requests WHERE id=$1',id))[0].status).toBe('pending')
 expect(await list(a)).toEqual([])
 expect((await p.block(a,b)).statusCode).toBe(204)
 expect((await get(b,'friend-requests')).statusCode).toBe(500)
})
it('new friendship past the 200-row list limit',async()=>{
 const [a,b]=await pair()
 const ids=Array.from({length:200},()=>newOpaqueId('acct'))
 await sql("INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT id,'peer_'||n,'2026-12-16',true FROM unnest($1::text[]) WITH ORDINALITY AS peers(id,n)",ids)
 await sql("INSERT INTO friendships(id,account_a,account_b,since) SELECT fid,least(id COLLATE \"C\",$3),greatest(id COLLATE \"C\",$3),now()-interval '1 day' FROM unnest($1::text[],$2::text[]) AS pairs(id,fid)",ids,ids.map(()=>newOpaqueId('fshp')),b.accountId)
 expect((await accept(b,(await ask(a,b,'ask_song')).json().id)).statusCode).toBe(200)
 expect((await list(a))[0].opener.introPromptId).toBe('ask_song')
 const items=await list(b);expect(items).toHaveLength(200)
 expect(items.some(f=>f.friend===a.accountId)).toBe(false)
 console.log('friendship #201 missing on recipient only')
})
