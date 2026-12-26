import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFileSync} from 'node:fs'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {buildApp,createAppPool} from '../../projects/yaarian/services/backend/src/app.ts'
import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts'
import {idleMedia} from '../../projects/yaarian/services/backend/src/pair-lock-harness.ts'
import {Delivery} from '../../projects/yaarian/services/backend/src/delivery.ts'
import {lockAccountForStatus} from '../../projects/yaarian/services/backend/src/db.ts'
import {makeInvitation,closeForPerson} from '../../projects/yaarian/services/backend/src/staff/codes.ts'
import {ban,suspend,lift} from '../../projects/yaarian/services/backend/src/staff/decide.ts'
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_k3c1s_test')
const suite=await isolatedDatabase()
const config={...suite.config,INVITATION_REQUIRED:true,CALL_RING_TIMEOUT_SECONDS:60}
const pool=n=>createAppPool(config.DATABASE_URL,n)
const pools={foreground:pool(10),maintenance:pool(3),delivery:pool(6),preAuth:pool(3)}
const svc={pool:pool(6),config,delivery:new Delivery(undefined),rooms:{deleteRoom:async()=>{}}}
const logs=[], values=new Set(), hashes=new Set(), staff='s62', sample='coral meadow example'
const app=buildApp({pools,config,redisPrefix:suite.redisPrefix,maintenance:true,media:idleMedia,log:line=>logs.push(line)})
const sql=async(text,...args)=>(await suite.pool.query(text,args)).rows
const sha=x=>createHash('sha256').update(x).digest('hex')
let base, n=0, issued=0
const id=p=>p.accountId
async function send(method,url,p,data,headers={}) {
 const t=performance.now()
 const res=await fetch(base+'/v1/'+url,{method,headers:{...headers,...p&&{Authorization:'Bearer '+p.sessionToken},...data&&{'Content-Type':'application/json'}},body:JSON.stringify(data)})
 const text=await res.text()
 return {status:res.status,body:text&&JSON.parse(text),ms:performance.now()-t}
}
async function ok(req,expected=200) {const r=await req; assert.equal(r.status,expected);return r.body}
async function code(p) {
 const out=await makeInvitation(svc,staff,{after:p?id(p):'nobody',days:14})
 assert.equal(out.answer,'done')
 issued++
 hashes.add(sha(out.code)); values.add(out.code)
 const rows=await sql('select * from invitations where code_hash=$1',sha(out.code))
 assert.equal(rows.length,1);assert(!JSON.stringify(rows).includes(out.code))
 return out.code
}
async function reg(c,installId=randomUUID()){
 const handle='coral_'+(++n)
 for(const v of [installId,sha(installId),handle]) values.add(v)
 const r=await send('POST','accounts',null,{handle,installId,clientVersion:'1.0.0',acceptedTermsVersion:'2026-12-16',declaredAdult:true},{'Invitation-Code':c})
 if(r.status===201){values.add(id(r.body));values.add(r.body.sessionToken)}
 return r
}
const join=async c=>ok(reg(c??await code()),201)
const close=p=>closeForPerson(svc,staff,id(p))
const done=async req=>assert.equal((await req).answer,'done')
const block=(p,q)=>ok(send('POST','blocks',p,{accountId:id(q)}),204)
const ask=(p,q)=>send('POST','friend-requests',p,{to:id(q),introPromptId:'new_here'})
const profile=p=>ok(send('PUT','me/profile',p,{languages:['en'],interests:['chess']}))
const get=(p,path)=>ok(send('GET',path,p))
const bar=(p,kind)=>kind==='ban'?ban(svc,staff,id(p),{reason:'rules'}):suspend(svc,staff,id(p),{reason:'rules',until:'until_lifted'})
const erase=p=>send('DELETE','account',p)
async function observe(p,q,control){
 const items=(await get(p,'discovery?languages=en')).items
 assert(items.some(a=>id(a)===id(control)))
 assert(!items.some(a=>id(a)===id(q)))
 assert.equal((await get(p,'friendships')).items.length,0)
 await ok(send('GET','profiles/'+id(q),p),404)
 await ok(ask(p,q),404)
 await ok(send('POST','reports',p,{targetAccountId:id(q),context:'profile',category:'other',text:sample}),204)
}
async function line(){
 const x=await join(),y=await join(),control=await join()
 for(const p of [x,y,control]) await profile(p)
 for(const kind of ['ban','suspend']){
  const a=await join()
  await block(a,x);await done(close(a))
  const c=await code(a),old=await code(a), b=await join(c)
  await profile(b);await block(y,b)
  await sql("insert into call_kind_restrictions(account_id,kind,restricted_until) values($1,'practice',now()+interval '1 day')",id(b))
  for(const q of [x,y]) {await observe(b,q,control);await observe(q,b,control)}
  await done(bar(a,kind));await ok(reg(old),403)
  assert.equal((await makeInvitation(svc,staff,{after:id(a),days:14})).answer,'barred')
  await ok(erase(b));await ok(reg(old),403)
  await done(lift(svc,staff,id(a)))
  const d=await join(old);await profile(d)
  for(const q of [x,y]) {await observe(d,q,control);await observe(q,d,control)}
  assert.equal((await sql('select 1 from call_kind_restrictions where account_id=$1',id(d))).length,1)
  assert.equal((await sql('select 1 from invitations where code_hash=$1',sha(old))).length,0)
  console.log('line',kind,'deleted while barred, lift, rejoined, blocks in both directions + profile, discovery, friends, requests, reports, restriction OK')
 }
}
async function races(){
 const before=async()=>Number((await sql('select deadlocks from pg_stat_database where datname=current_database()'))[0].deadlocks)
 const d=await before()
 for(const kind of ['two','ordinary','suspend','ban','lift','delete','close']){
  const outcomes=[]
  for(let k=0;k<3;k++){
   const a=await join();await done(close(a))
   const c=await code(a),other=await code(kind==='ordinary'?null:a)
   const b=['two','ordinary'].includes(kind)?null:await join(other)
   if(kind==='lift')await done(bar(b,'suspend'))
   const phone=randomUUID()
   const first=()=>reg(c,phone)
   const second=()=>kind==='two'?reg(other):kind==='ordinary'?reg(other,phone):kind==='delete'?erase(b):kind==='close'?close(b):kind==='lift'?lift(svc,staff,id(b)):bar(b,kind)
   const db=await suite.pool.connect()
   let both
   try{
    await db.query('begin')
    if(kind==='ordinary')await db.query('lock table invitations in share mode')
    else await lockAccountForStatus(db,id(b??a))
    const start=k%2?[second,first]:[first,second]
    const one=start[0]()
    await wait(25)
    both=Promise.all([one,start[1]()])
    let count=0
    for(let i=0;i<100 && count<2;i++){
     await wait(8)
     count=(await sql('select pid from pg_stat_activity where datname=current_database() and $1=any(pg_blocking_pids(pid))',db.processID)).length
    }
    assert.equal(count,2,'both must wait on this test transaction: '+kind)
    await db.query('commit')
   }finally{await db.query('rollback');db.release()}
   const results=(await both).map(r=>r.answer??r.status)
   if(k%2)results.reverse()
   outcomes.push(results)
   if(kind==='two')assert.deepEqual([...results].sort(),[201,403])
   else if(kind==='ordinary'){assert(results.includes(201));assert(results.every(v=>[201,409].includes(v)))}
   else {assert.equal(results[1],kind==='delete'?200:'done');assert((['close','delete'].includes(kind)?[403,201]:[403]).includes(results[0]))}
   const survivors=await sql("select status from accounts where line_id=(select line_id from accounts where id=$1) and status<>'closed'",id(a))
   assert(survivors.length<=1)
   if(kind==='ordinary')assert.equal((await sql('select id from accounts where install_hash=$1',sha(phone))).length,1)
  }
  console.log(kind,'3 pairs, both waiters confirmed',outcomes)
 }
 await wait(1100)
 assert.equal(await before(),d)
 console.log('database deadlock counter unchanged')
}

async function refusals(){
 const used=await code(),p=await join(used), expired=await code()
 await sql('update invitations set expires_at=now() where code_hash=$1',sha(expired))
 await done(close(p));const foreign=await code(p);await join(await code(p))
 const fake='0123456789ABCDEF';values.add(fake)
 const other=await isolatedDatabase()
 let remote
 try{
  const made=await makeInvitation({...svc,pool:other.pool},staff,{after:'nobody',days:14})
  assert.equal(made.answer,'done')
  remote=made.code
  values.add(remote);hashes.add(sha(remote))
 }finally{await other.close()}
 const times=[[],[],[],[],[]],cases=[used,expired,foreign,fake,remote]
 for(let i=0;i<5;i++)for(let j=0;j<5;j++){
  const k=(i+j)%5,r=await reg(cases[k])
  assert.equal(r.status,403);assert.deepEqual(r.body,{error:'invitation_required'})
  times[k].push(r.ms)
 }
 const phone=randomUUID()
 for(let i=0;i<6;i++) await ok(reg(fake,phone),i===5?429:403)
 console.log('403 identical body. used, expired, linked with living successor, unknown, other schema medians ms',times.map(a=>a.sort((a,b)=>a-b)[2].toFixed(2)),'sixth 429')
}
let child
async function notice(kind,way){
 const p=await join(),q=await join()
 let path,call,friendshipId
 const caller=kind.endsWith('caller')?p:q, callee=caller===q?p:q
 const req=await ok(kind==='incoming'?ask(q,p):ask(p,q),201)
 if(!['request','incoming'].includes(kind)){
  await ok(send('POST','friend-requests/'+req.id+'/actions',q,{requestId:req.id,action:'accept'}))
  friendshipId=(await get(q,'friendships')).items[0].id
  path='friendships/'+friendshipId+'/'
  await sql("update friendships set since=now()-interval '25 hours' where id=$1",friendshipId)
  for(const u of [q,p])await ok(send('POST',path+'messages',u,{friendshipId,text:sample}),201)
  if(kind!=='unread'){
   for(const u of [q,p])await ok(send('PUT',path+'call-consent',u,{friendshipId,enabled:true}))
   call=await ok(send('POST','calls',caller,{friendshipId}),201)
   if(kind.startsWith('accepted'))await ok(send('POST','calls/'+call.id+'/actions',callee,{callId:call.id,action:'accept'}))
  }
 }
 const socket=new WebSocket(base.replace('http:','ws:')+'/v1/events',['yaarian.v1',q.sessionToken])
 try{
  await new Promise((res,rej)=>{socket.onopen=res;socket.onerror=()=>rej(new Error('ws open'))})
  await wait(150)
  const events=[],t=performance.now()
  socket.onmessage=e=>events.push({data:JSON.parse(e.data),ms:Math.round(performance.now()-t)})
  if(way==='block')await block(p,q)
  else {
   const result=once(child,'message',{signal:AbortSignal.timeout(8000)})
   child.send(id(p));assert.equal((await result)[0],'done')
  }
  await wait(650)
  const types=events.map(e=>e.data.type)
  assert(!/staff|closed|close_account/i.test(JSON.stringify(events)))
  assert.equal((await get(q,'friendships')).items.length,0)
  const statuses=(await get(q,'friend-requests')).items.map(r=>r.status)
  assert(!statuses.includes('pending'))
  const chat=path?(await send('GET',path+'messages',q)).status:null
  const state=call?(await sql('select state from calls where id=$1',call.id))[0].state:null
  console.log(kind,way,types,events.map(e=>e.ms),statuses,chat,state)
  if(['request','incoming'].includes(kind))assert.deepEqual(types,['friend.request.updated'])
  if(call)assert.deepEqual(types,['call.'+(kind.startsWith('accepted')?'ended':caller===p?'cancelled':'declined')])
  const view=call?await send('GET','calls/'+call.id,q):null
  if(view)assert(!/staff|closed|close_account/i.test(JSON.stringify(view.body)))
  return {types,statuses,chat,state,callStatus:view?.status,callState:view?.body?.state,fields:events.map(e=>Object.keys(e.data).sort())}
 }finally{socket.close()}
}
async function notices(){
 child=fork(new URL('./staff-child.mts',import.meta.url),[],{env:{...process.env,DATABASE_URL:config.DATABASE_URL}})
 try{
 assert.equal((await once(child,'message',{signal:AbortSignal.timeout(8000)}))[0],'ready')
 for(const kind of ['request','incoming','unread','ring-caller','ring-callee','accepted-caller','accepted-callee']){
  const normal=await notice(kind,'block')
  assert.deepEqual(await notice(kind,'close'),normal)
 }
 }finally{if(child.connected){child.send('finish');await once(child,'exit')}}
}
async function uncertain(){
 const p=await join()
 let timed=0
 const slow={...svc,pool:{connect:async()=>{
  const client=await svc.pool.connect()
  return Object.assign(Object.create(client),{query:async(...args)=>{
   if((args[0].text??args[0])==='COMMIT'){
    timed++
    await client.query('rollback')
    throw Object.assign(new Error('statement timeout'),{code:'57014'})
   }
   return client.query(...args)
  },release:()=>client.release(true)})
 }}}
 assert.deepEqual(await closeForPerson(slow,staff,id(p)),{answer:'unsure'})
 await done(close(p))
 assert.deepEqual(await makeInvitation(slow,staff,{after:id(p),days:14}),{answer:'unsure'})
 await join(await code(p))
 assert.equal(timed,2)
 console.log('simulated COMMIT timeout with rollback, unsure twice, retries successful')
 const a=await join()
 let lost=0
 const failing={...svc,pool:{connect:async()=>{
  const client=await svc.pool.connect()
  return Object.assign(Object.create(client),{query:async(...args)=>{
   const result=await client.query(...args)
   if((args[0].text??args[0])==='COMMIT'){lost++;throw new Error('reply lost')}
   return result
  },release:()=>client.release(true)})
 }}}
 assert.deepEqual(await closeForPerson(failing,staff,id(a)),{answer:'unsure'})
 assert.equal((await close(a)).answer,'already')
 assert.equal((await sql("select 1 from staff_log where action='close_account' and account_id=$1",id(a))).length,1)
 assert.deepEqual(await makeInvitation(failing,staff,{after:id(a),days:14}),{answer:'unsure'})
 assert.equal(lost,2);issued++
 const retry=await code(a)
 const left=await sql('select code_hash from invitations where after_account_id=$1',id(a))
 assert.equal(left.length,2);left.forEach(r=>hashes.add(r.code_hash))
 await join(retry)
 assert.equal((await sql("select 1 from accounts where line_id=(select line_id from accounts where id=$1) and status<>'closed'",id(a))).length,1)
 console.log('two committed replies lost: unsure twice, close retry already, invitation retry leaves two hashes before use, one living account after retry')
}
async function checkLogs(){
 const rows=await sql('select * from staff_log order by n')
 const audit=JSON.stringify(rows),captured=logs.join('\n')
 assert(logs.length>0)
 assert(rows.every(r=>r.staff===staff && (r.action==='invite'?r.account_id===null:!!r.account_id)))
 assert.equal(rows.filter(r=>r.action==='invite').length,issued)
 for(const r of await sql('select code_hash from invitations'))hashes.add(r.code_hash)
 for(const v of [...values,...hashes,sample]){
  assert(!captured.includes(v),'private value in server log')
  if(!v.startsWith('acct_'))assert(!audit.includes(v),'private value in audit log')
 }
 writeFileSync(new URL('./'+process.argv[2]+'.server.log',import.meta.url),captured)
 console.log('log lines, values checked, staff rows, invite rows',logs.length,values.size+hashes.size+1,rows.length,issued)
}
try{
 base=await app.listen({host:'127.0.0.1',port:0})
 if(process.argv[2]==='primary'){await line();await races()}
 else {await refusals();await uncertain();await notices()}
}finally{
 await app.close()
 await svc.pool.end()
 for(const p of Object.values(pools))if(!p.ended)await p.end()
 try{await checkLogs()}finally{await suite.close()}
}
