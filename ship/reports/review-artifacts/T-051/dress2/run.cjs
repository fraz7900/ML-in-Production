const {Client}=require('../../projects/yaarian/node_modules/pg')
const {randomUUID,randomBytes}=require('node:crypto')
const {readFileSync,appendFileSync}=require('node:fs')
const {spawn,spawnSync}=require('node:child_process')
const {once}=require('node:events')
const {resolve}=require('node:path')
const assert=require('node:assert/strict')
const wait=require('node:timers/promises').setTimeout
const cwd='projects/yaarian/services/backend', env={PATH:process.env.PATH}
const base='http://127.0.0.1:29541'
const log=(...args)=>{console.log(...args);appendFileSync('data/dress2/trace.log',args.join(' ')+'\n')}
const json=JSON.stringify
async function run(all){
 const file=resolve(all?'data/dress2/all.env':'data/dress2/chats.env')
 const settings=require('node:util').parseEnv(readFileSync(file,'utf8'))
 const db=new Client({connectionString:settings.DATABASE_URL})
 const sql=async(q,v)=>(await db.query(q,v)).rows
 const first=async(q,v)=>(await sql(q,v))[0]
 const args=['--env-file='+file]
 const sensitive=[settings.LIVEKIT_API_KEY,settings.LIVEKIT_API_SECRET,settings.DISCOVERY_CURSOR_SECRET,new URL(settings.DATABASE_URL).password]
 const raw=[],users={},ws={},events={}
 let proc,done
 const capture=b=>raw.push(b.toString())
 async function start(preview=false){
   proc=spawn('node',[...args,'dist/index.js'],{cwd,env:preview?{...env,ERASING:'chats'}:env})
   log('start',preview?'preview':settings.ERASING,'FILES',settings.FILES??'unset','pid',proc.pid)
   done=once(proc,'close')
   proc.stdout.on('data',capture);proc.stderr.on('data',capture)
   for(let i=0;i<125;i++){
     await wait(100)
     if(proc.exitCode!==null)throw Error('startup')
     if(await fetch(base+'/readyz').then(async r=>{await r.text();return r.status===200}).catch(()=>false)){
       log('readyz 200');return
     }
   }
   throw Error('not ready')
 }
 async function stop(){
   if(proc.exitCode===null&&!proc.killed)proc.kill('SIGTERM')
   const [code,signal]=await done
   log('stop',proc.pid,code,signal)
   proc=null
   assert.equal(code,0)
 }
 function operator(action,allowed=[0],mode){
   const r=spawnSync('node',[...args,'dist/safety/erase/main.js',action],{cwd,env:mode?{...env,ERASING:mode}:env,encoding:'utf8'})
   log(action,'exit',r.status,r.stdout.trim(),r.stderr.trim())
   assert(allowed.includes(r.status))
 }
 function staff(...keys){
   const r=spawnSync('python3',['data/dress2/terminal.py',file,...keys,'q'],{encoding:'utf8',env,timeout:25000})
   const codes=Array.from(r.stdout.matchAll(/^([A-Z0-9]{4} ){3}[A-Z0-9]{4}$/gm),m=>m[0].replaceAll(' ',''))
   sensitive.push(...codes)
   appendFileSync('data/dress2/staff.log',r.stdout.replace(/^([A-Z0-9]{4} ){3}[A-Z0-9]{4}$/gm,'[redacted]')+'\n')
   log('terminal',keys.join(' '),'exit',r.status,'codes',codes.length)
   assert.equal(r.status,0,r.stderr)
   return {codes,screen:r.stdout}
 }
 async function http(who,method,path,body,expected=200,headers={},silent=false){
   const token=users[who]?.sessionToken
   const r=await fetch(base+'/v1/'+path,{method,headers:{'Client-Version':'0.1.0',...token&&{Authorization:'Bearer '+token},...body&&{'Content-Type':'application/json'},...headers},body:json(body),signal:AbortSignal.timeout(8000)})
   const s=await r.text(),out=s?JSON.parse(s):{}
   if(path==='accounts'&&r.status===409)assert.match(r.headers.get('Existing-Account')||'',/^[A-Za-z0-9_-]{43}$/)
   if(!silent||r.status>=500)log(who,method,path.replace(/(acct|fshp|freq|call|treq)_[\w-]+/g,'$1_ID'),r.status,out.error||'')
   assert([expected].flat().includes(r.status),[who,method,path,r.status,out.error].join(' '))
   return out
 }
 const get=(w,p,e)=>http(w,'GET',p,undefined,e)
 const post=(w,p,b,e=201,quiet)=>http(w,'POST',p,b,e,{},quiet)
 const put=(w,p,b,e)=>http(w,'PUT',p,b,e)
 const del=()=>http('A','DELETE','account')
 const id=w=>users[w].accountId
 const join=async(w,installId,code,e=201)=>{
   const handle='FernTrail'+w
   sensitive.push(handle,installId)
   const r=await http('-','POST','accounts',{installId,handle,clientVersion:'0.1.0',declaredAdult:true,acceptedTermsVersion:'2026-12-01'},e,code?{'Invitation-Code':code}:{})
   if(e===201){users[w]=r;sensitive.push(r.sessionToken,r.accountId);assert.equal(r.handle,handle)}
   else if(e===403)assert.equal(r.error,'invitation_required')
 }
 async function connect(w){
   const sock=ws[w]=new WebSocket('ws://127.0.0.1:29541/v1/events',['yaarian.v1',users[w].sessionToken])
   events[w]??=[]
   sock.onmessage=e=>events[w].push(JSON.parse(e.data))
   sock.onclose=e=>log('ws close',w,e.code)
   sock.onerror=()=>log('ws error',w)
   await once(sock,'open');assert.equal(sock.protocol,'yaarian.v1');log('ws open',w)
 }
 const req=(a,b)=>post(a,'friend-requests',{to:id(b),introPromptId:'ask_tea'})
 async function pair(a,b,action='accept'){
   const r=await req(a,b)
   const ans=await post(b,'friend-requests/'+r.id+'/actions',{requestId:r.id,action},200)
   if(action==='decline'){assert.equal(ans.status,'declined');return}
   assert.equal(ans.friendship.opener.introPromptId,'ask_tea')
   return ans.friendship.id
 }
 const chat=f=>'friendships/'+f+'/messages'
 const say=(a,f,text,quiet)=>post(a,chat(f),{friendshipId:f,text},201,quiet)
 const report=(a,b,messageId)=>post(a,'reports',{targetAccountId:id(b),category:'harassment',context:messageId?'chat':'profile',messageId,text:'WillowNote'},204)
 const discover=async w=>(await get(w,'discovery?languages=en')).items
 const profile=(a,b,e)=>get(a,'profiles/'+id(b),e)
 const state=w=>get(w,'account/status')
 const files=async()=>{for(const route of ['files','files/probe','files/probe/content']){
   await get('B',route,404);await post('B',route,{},404)
 }}
 try{
   await db.connect()
   assert.equal((await first("select count(*)::int n from pg_tables where schemaname='public'")).n,0)
   if(all){await start(true);operator('check',[0],'chats');operator('dry-run',[0],'chats');await stop()}
   await start()
   log('migrations',(await first('select count(*) n from schema_migrations')).n)
   operator('check')
   const {codes}=staff(...Array(4).fill(['3','no','new','']).flat())
   assert.equal(codes.length,4)
   const phone=randomUUID()
   await join('Y',randomUUID(),null,403)
   await join('Y',randomUUID(),'ZYXW9876ABCD3456',403)
   await join('A',phone,codes[0])
   await join('Y',randomUUID(),codes[0],403)
   for(const [i,w] of [...'BCD'].entries())await join(w,randomUUID(),codes[i+1])
   const card=bio=>({bio,interests:['chess'],languages:['en']})
   for(const bad of ['https://example.org','fern@example.org','0300 1234567'])await put('A','me/profile',card(bad),400)
   for(const w of 'ABCD'){
     const bio='Bluebell chess '+w
     assert.equal((await put(w,'me/profile',card(bio))).bio,bio)
     await connect(w)
   }
   await join('X',phone,null,409)
   assert.equal((await discover('A')).length,3)
   assert.equal((await profile('B','A')).bio,'Bluebell chess A')
   await files()
   await post('A','friend-requests',{to:id('B'),introPromptId:'voice_later'},400)
   const ab=await pair('A','B'),ac=await pair('A','C'),bc=await pair('B','C')
   await pair('A','D','decline')
   const firstMsg=await say('A',ab,'Foxtail story')
   await wait(200)
   assert(events.B.some(e=>e.message?.id===firstMsg.id))
   assert(events.B.some(e=>e.type==='friend.request.received'))
   ws.B.close();await once(ws.B,'close')
   const missed=await say('A',ab,'Foxtail offline')
   await connect('B')
   assert((await get('B',chat(ab))).items.some(m=>m.id===missed.id))
   for(let i=0;i<5;i++)for(const w of 'AB')await say(w,ab,'Foxtail '+w+i,true)
   for(const w of 'AB'){
     const answer=await put(w,'friendships/'+ab+'/call-consent',{friendshipId:ab,enabled:true})
     log('preference',w,json(answer).replaceAll(ab,'pair'))
   }
   log('settings',json(await get('A','me/call-settings')))
   await post('A','calls',{friendshipId:ab},409)
   const callId='call_'+randomBytes(18).toString('base64url'), requestId='treq_'+randomBytes(18).toString('base64url')
   await get('A','calls/'+callId,404)
   for(const action of ['accept','decline','cancel','end'])await post('A','calls/'+callId+'/actions',{callId,action},404)
   await post('A','calls/'+callId+'/token',undefined,404)
   for(const a of [await get('A','me/practice'),await put('A','me/practice',{requestsOn:true})]){
     log('practice',json(a));assert.equal(a.state,'practice_off')
   }
   await post('A','talk-requests',{to:id('B'),kind:'practice',language:'en',promptId:'practice_short',idempotencyKey:randomUUID()},[403,409])
   log('talk list',json(await get('A','talk-requests')))
   await get('A','talk-requests/'+requestId,404)
   for(const action of ['accept','decline','cancel'])await post('A','talk-requests/'+requestId+'/actions',{requestId,action},[404,409])
   assert.equal((await first('select (select count(*) from calls)+(select count(*) from talk_requests) n')).n,'0')
   if(!all){
     const stats={},sent=[],times=[],expected={A:[],B:[],C:[]}
     const t=performance.now()
     const load=async()=>{
       while(performance.now()-t<30000){
         const key='yr1_'+randomBytes(32).toString('base64url')
         times.push(performance.now())
         sent.push(fetch(base+'/v1/me/profile',{headers:{Authorization:'Bearer '+key,'Client-Version':'0.1.0'},signal:AbortSignal.timeout(4000)}).then(async r=>{
           const s=r.status+' '+(await r.json()).error; stats[s]=(stats[s]||0)+1
         }).catch(()=>stats.failed=(stats.failed||0)+1))
         await wait(6)
       }
       await Promise.all(sent)
     }
     const writers=async()=>{
       for(let i=0;i<30;i++){
         await Promise.all([['A','B',ab],['B','C',bc],['C','A',ac]].map(async ([w,to,f])=>{
           const m=await say(w,f,'Foxtail wave '+w+i,true)
           expected[w].push(m.id);expected[to].push(m.id)
           const history=await http(to,'GET',chat(f),undefined,200,{},true)
           assert.equal(history.items.filter(x=>x.id===m.id).length,1)
         }))
         await wait(950)
       }
     }
     const result=await Promise.allSettled([load(),writers()])
     let peak=0,j=0
     for(let i=0;i<times.length;i++){while(times[j]<=times[i]-1000)j++;peak=Math.max(peak,i-j+1)}
     log('unknown sign-ins',json(stats),'peak/s',peak,'last ms',Math.round(times.at(-1)-t),'chat',result[1].status)
     for(const r of result)if(r.status==='rejected')throw r.reason
     assert.equal(stats['401 unauthorized'],sent.length);assert(peak<=200)
     for(const w of 'ABC'){
       const messages=events[w].filter(e=>e.message?.text.startsWith('Foxtail wave')).map(e=>e.message)
       const own=messages.filter(m=>m.from===id(w)).length
       const ids=messages.map(m=>m.id)
       log('wave WS',w,'sent',own,'received',messages.length-own,'distinct',new Set(ids).size)
       assert.equal(own,30);assert.equal(new Set(ids).size,60);assert.deepEqual(ids.sort(),expected[w].sort())
     }
   }else{await say('B',bc,'Foxtail stays');await say('C',ac,'Foxtail leaves')}

   await report('B','D')
   const staffD=(...ops)=>staff('1','1',...ops,'b','b').screen
   assert(staffD('e','empty').includes('Bluebell chess D'))
   assert.equal((await get('D','me/profile')).bio,undefined)
   assert.equal(ws.D.readyState,1)
   for(const [key,word,expected] of [['s','suspend','suspended'],['x','ban','banned']]){
     staffD(key,'2',word)
     await wait(150)
     const status=await state('D')
     log('staff',word,json(status),'socket',ws.D.readyState)
     assert(json(status).includes(expected))
     assert.equal(ws.D.readyState,3)
     await get('D','me/profile',403)
     await profile('B','D',404)
     staff('2','1','lift','b')
     assert(json(await state('D')).includes('active'))
     await connect('D')
   }
   staffD('c','4','Pinewood decision.','close')
   assert.equal((await first("select count(*) n from reports where outcome='breach_action'")).n,'1')
   await report('B','A',firstMsg.id)
   await report('C','A')
   await post('A','blocks',{accountId:id('D')},204)
   await profile('D','A',404);await profile('A','D',404)
   await post('D','friend-requests',{to:id('A'),introPromptId:'ask_tea'},404)
   const hist0=await get('C',chat(bc))
   await sql('BEGIN')
   await sql('LOCK TABLE messages,friend_requests,account_erasures IN SHARE MODE')
   const results=Promise.allSettled([say('C',bc,'Foxtail crossing'),req('B','D'),del()])
   let pending=[]
   for(let i=0;i<80;i++){
     await wait(10)
     pending=await sql("select distinct pid,relation::regclass::text as rel from pg_locks where database=(select oid from pg_database where datname=current_database()) and not granted and pg_backend_pid()=any(pg_blocking_pids(pid))")
     if(new Set(pending.map(r=>r.pid)).size===3)break
   }
   log('writes blocked by this transaction at SIGTERM',json(pending))
   proc.kill('SIGTERM')
   await wait(80)
   await sql('COMMIT')
   const replies=await results
   log('in flight',replies.map(r=>r.status==='fulfilled'?'ok':r.reason.message).join(' / '))
   await stop()
   await start()
   for(const w of 'BCD'){await get(w,'me/profile');await connect(w)}
   await get('A','me/profile',401)
   const receipt=await del()
   assert.equal((await first("select count(*) n from account_erasures")).n,'1')
   const hist=await get('B',chat(bc))
   assert.deepEqual(hist.items.slice(0,-1),hist0.items)
   assert.equal(hist.items.at(-1).text,'Foxtail crossing')
   const requests=(await get('D','friend-requests')).items.filter(x=>x.from===id('B'))
   assert.equal(requests.length,1)
   if(replies[0].value)assert.deepEqual(hist.items.at(-1),replies[0].value)
   if(replies[1].value)assert.equal(requests[0].id,replies[1].value.id)
   if(replies[2].value)assert.deepEqual(receipt,replies[2].value)
   log('recovered once message/request/deletion',hist.items.length-hist0.items.length,requests.length,1)
   assert.equal(new Set(pending.map(r=>r.pid)).size,3)
   const gone=async()=>{
     await profile('B','A',404)
     assert(!(await discover('B')).some(x=>x.accountId===id('A')))
     assert(!(await get('B','friendships')).items.some(x=>x.friend===id('A')))
     await get('B',chat(ab),404)
     await post('B',chat(ab),{friendshipId:ab,text:'Foxtail ended'},404)
     await get('B','friendships/'+ab+'/call-consent',404)
   }
   await gone()
   const readA=(linked=false)=>{
     const s=staff('1','1','b','2','b','b').screen
     log('staff saw deletion, message, bio, profile erased, linked',s.includes('deleted this account'),s.includes('Foxtail story'),s.includes('Bluebell chess A'),s.includes('not stored any more'),s.includes('This person has a newer account.'))
     assert(s.includes('Foxtail story')&&s.includes('Bluebell chess A'))
     if(linked){
       assert(s.includes('This person has a newer account.')&&s.includes('FernTrailR')&&s.includes('Bluebell again'))
       assert.equal(s.includes('not stored any more'),all)
     }else assert(s.includes('deleted this account')&&s.includes('Bio now: not shown.'))
   }
   readA()
   await join('R',phone,null,403)
   const linked=staff('4','FernTrailA','code','').codes
   assert.equal(linked.length,1)
   await join('R',phone,linked[0])
   await put('R','me/profile',card('Bluebell again'))
   await profile('D','R',404)
   assert.equal((await get('R','friendships')).items.length,0)
   assert.equal((await first('select count(*) n from accounts where line_id=(select line_id from accounts where id=$1)',[id('A')])).n,'2')
   const snapshot=async()=>[
     await sql('select * from accounts where id<>$1 order by id',[id('A')]),
     await sql('select * from sessions order by account_id'),
     await sql('select * from friend_requests where $1 not in(sender,recipient) order by id',[id('A')]),
     await sql('select * from friendships where id=$1',[bc]),
     await sql('select * from messages where friendship_id=$1 order by id',[bc]),
     await sql('select * from reports order by id'),
     await sql('select * from blocks order by blocker,target'),
     await sql('select * from staff_log order by n')
   ]
   const before=await snapshot()
   log('before: other accounts/sessions/requests/friendships/messages, reports/blocks/log',json(before.map(r=>r.length)))
   const totals=async()=>first("select (select count(*)::int from messages where friendship_id<>$1) messages,(select count(*)::int from friendships where id<>$1) pairs,(select count(*)::int from friendships where id<>$1 and (opener_asked_by is not null or opener_prompt_id is not null or opener_interest is not null or opener_language is not null or chat_erased_at is null)) uncleared,(select count(*)::int from friend_requests where $2 in(sender,recipient)) requests,(select count(*)::int from consents) consents,sign_in_hash is not null as hash,profile_erased_at is not null as profile,erased_at is not null as complete from accounts join account_erasures on account_id=id where id=$2",[bc,id('A')])
   const initial=await totals()
   log('initial A',json(initial))
   assert(initial.messages>0&&initial.requests>0&&initial.consents===2&&initial.pairs===2&&initial.hash)
   operator('check')
   await sql('BEGIN')
   const shift=all?'678 hours':'50 hours'
   await sql('update accounts set closed_at=closed_at-$1::interval,created_at=created_at-$1::interval where id=$2',[shift,id('A')])
   await sql('update account_erasures set asked_at=asked_at-$1::interval,due_at=due_at-$1::interval,sign_in_kept_until=sign_in_kept_until-$1::interval where account_id=$2',[shift,id('A')])
   await sql('update friend_requests set created_at=created_at-$1::interval,expires_at=expires_at-$1::interval where $2 in(sender,recipient)',[shift,id('A')])
   await sql('COMMIT')
   log('shifted closure, receipt and requests by',shift)
   operator('check',[1])
   operator('dry-run')
   for(let i=0;i<160;i++){
     await wait(1000)
     const a=await totals()
     if(i%15===0)log('after',i+1,'seconds',json(a))
     if(!a.messages&&!a.hash&&(!all||a.complete))break
   }
   const a=await totals()
   log('after loop',json(a))
   operator('check')
   operator('dry-run')
   assert.deepEqual(a,{messages:0,pairs:all?0:2,uncleared:0,requests:all?0:initial.requests,consents:all?0:2,hash:false,profile:all,complete:all})
   const shell=await first('select * from accounts where id=$1',[id('A')])
   assert.equal(shell.handle,'FernTrailA');assert.equal(shell.status,'closed');assert.equal(shell.install_hash,null)
   if(all){
     for(const [k,v] of Object.entries({bio:'',languages:[],interests:[],terms_version:null,client_version:null,quiet_hours:null,email_confirmed_at:null,install_id:null,declared_adult:false,receive_calls:false,profile_set:false,practice_requests:false,call_settings_revision:'1',age_assurance:'declared'}))assert.deepEqual(shell[k],v,k)
   }else assert.equal(shell.bio,'Bluebell chess A')
   const after=await snapshot()
   assert.equal(before[5].filter(r=>r.evidence_text==='Foxtail story').length,1)
   assert.equal(before[5].filter(r=>r.bio==='Bluebell chess A').length,1)
   for(const [i,rows] of after.entries()){
     assert(Array.isArray(rows)&&Array.isArray(before[i]))
     assert.equal(rows.length,before[i].length)
     for(const [j,row] of rows.entries()){
       const old=before[i][j]
       const changes=Object.keys(row).filter(k=>json(old[k])!==json(row[k]))
       if(changes.length)log('delta',i,j,changes.join(','))
       if(!i&&all&&[id('B'),id('C'),id('D')].includes(row.id)){
         log('surviving request participant use',old.used,row.used)
         assert.equal(old.used,'no'); assert.equal(row.used,'reached')
         // request-step.ts persists the already observable usage before deleting each request
         old.used='reached'
       }
     }
   }
   assert.equal(before[6].length,2)
   for(const w of 'AR')assert(after[6].some(row=>row.blocker===id(w)&&row.target===id('D')))
   for(let i=0;i<before.length;i++)assert(json(before[i])===json(after[i]),'snapshot '+i)
   log('survivors match expected rows, both blocks present')
   await gone()
   await profile('C','A',404)
   await get('C',chat(ac),404)
   assert.deepEqual(await get('C',chat(bc)),hist)
   assert((await get('D','friend-requests')).items.some(x=>x.id===requests[0].id))
   await profile('D','R',404)
   await get('R','me/profile')
   await http('A','DELETE','account',undefined,401)
   readA(true)
   const last=await say('B',bc,'Foxtail continued')
   await wait(200)
   assert(events.C.some(e=>e.message?.id===last.id))
   assert(!Object.values(events).flat().some(e=>e.type.startsWith('call.')||e.type.startsWith('talk.')))
   assert.equal((await first('select count(*) n from sessions where account_id=$1',[id('A')])).n,'0')
   await stop()
   if(!all)for(const limits of [{},{FILES_MAX_TOTAL_MB:'5000',FILES_MAX_EVIDENCE_MB:'1000'}]){
     const r=spawnSync('node',[...args,'dist/index.js'],{cwd,env:{...env,FILES:'on',...limits},timeout:8000,encoding:'utf8'})
     capture(r.stdout);capture(r.stderr)
     log('FILES on',r.status,r.stderr.trim())
     assert.equal(r.status,1)
     assert.equal(r.stderr.trim(),limits.FILES_MAX_TOTAL_MB?'files_not_built':'files_limit_setting_required')
   }
   log('scenario complete',settings.ERASING)
 }finally{
   await db.query('ROLLBACK').catch(()=>{})
   await db.end()
   if(proc)await stop().catch(()=>{})
   const output=raw.join('')
   const lines=output.trim().split('\n').filter(Boolean)
   const counts={}
   for(const line of lines){
     let key=line
     if(line.startsWith('{')){
       const o=JSON.parse(line)
       delete o.duration
       key=json(o)
     }
     counts[key]=(counts[key]||0)+1
   }
   const unsafe=sensitive.some(s=>s&&output.includes(s))||/Foxtail|WillowNote|Bluebell|Pinewood|yr1_|127\.0\.0\.1|example\.org|0300 1234567|ZYXW9876ABCD3456|::1/.test(output)
   log('server lines',lines.length,'sensitive',unsafe)
   assert(!unsafe)
   appendFileSync('data/dress2/server.log',output)
   appendFileSync('data/dress2/lines.log',settings.ERASING+'\n'+json(counts)+'\n')
 }
}
run(process.argv[2]==='all').catch(e=>{log('failed',e.stack);process.exitCode=1})
