'use strict'
const fs=require("node:fs"),assert=require("node:assert/strict"),{spawn,spawnSync}=require("node:child_process"),{once}=require("node:events"),{setTimeout:wait}=require("node:timers/promises"),{randomBytes,randomUUID,createHash}=require("node:crypto")
const cwd=fs.realpathSync('projects/yaarian/services/backend'),load=require("node:module").createRequire(cwd+'/package.json'),{Client}=load('pg'),{Redis}=load('ioredis')
const redisUrl='redis://127.0.0.1:6379/9',http='http://127.0.0.1:26751',db='yaarian_dress_test'
const cfg=fs.readFileSync(cwd+'/README.md','utf8').split('### For the first outside test')[1].split('~~~'.replaceAll('~',String.fromCharCode(96))+'env\n')[1].split('\n'+String.fromCharCode(96))[0]
const local=fs.readFileSync(cwd+'/../../infra/docker-compose.yml','utf8')
const value=k=>local.match(new RegExp(k+': (\\S+)'))[1]
const pgBase='postgresql://'+value('POSTGRES_USER')+':'+value('POSTGRES_PASSWORD')+'@127.0.0.1:5432/'
const content=cfg.replace(/DATABASE_URL=.*/,'DATABASE_URL='+pgBase+db).replace(/REDIS_URL=.*/,'REDIS_URL='+redisUrl).replace(/<[^>]+>/g,()=>randomBytes(32).toString('hex'))+'\nPORT=26751\nLIVEKIT_WEBHOOK_PORT=26752\n'
process.umask(0o077)
fs.writeFileSync(__dirname+'/server.env',content)
const env={PATH:process.env.PATH,TERM:'xterm',...require('node:util').parseEnv(content)}
assert.equal(env.ERASING,'chats');assert.equal(env.REDIS_URL,redisUrl);assert.equal(env.DATABASE_URL,pgBase+db)
const redis=new Redis(redisUrl,{lazyConnect:true,maxRetriesPerRequest:1}),admin=new Client({connectionString:pgBase+'postgres'}),sql=new Client({connectionString:pgBase+db})
const trace=__dirname+'/trace.log',serverlog=__dirname+'/server.log'
fs.writeFileSync(trace,'');fs.writeFileSync(serverlog,'')
function log(...args){const s=args.map(a=>typeof a==='string'?a:JSON.stringify(a)).join(' ');fs.appendFileSync(trace,s+'\n');console.log(s)}
const ids=new Set(),sensitive=new Set(['127.0.0.1','yr1_','acct_','fshp_',env.LIVEKIT_API_KEY,env.LIVEKIT_API_SECRET,env.DISCOVERY_CURSOR_SECRET])
let proc,staff,buf='',made=false,running=false
async function stop(){
 if(proc?.exitCode===null && !proc.signalCode){
 const exit=once(proc,'close'),t=Date.now(); proc.kill('SIGTERM')
 log('SIGTERM',proc.pid,await exit,Date.now()-t,'ms')
 }
 proc=null
}
async function start(){
 const fd=fs.openSync(serverlog,'a')
 proc=spawn(process.execPath,['dist/index.js'],{cwd,env,stdio:['ignore',fd,fd]});fs.closeSync(fd)
 log('node dist/index.js PID',proc.pid)
 for(let i=0;i<150;i++){
 await wait(100);assert.equal(proc.exitCode,null,'server stopped')
 if(!fs.readFileSync(serverlog,'utf8').includes('commit'))continue
 const ok=await fetch(http+'/readyz').catch(()=>null)
 if(ok?.ok){log('readyz',ok.status,'healthz',(await fetch(http+'/healthz')).status);return}
 }
 throw Error('not ready')
}
function check(){
 const r=spawnSync(process.execPath,['dist/safety/erase/main.js','check'],{cwd,env,encoding:'utf8'})
 log('erase check',r.status,r.stdout.trim(),r.stderr.trim())
}
const redactCode=s=>s.replace(/[A-Z0-9]{4}(?: [A-Z0-9]{4}){3}/g,'[hidden]')
async function key(k,pattern,quiet=false){
 if(k!==null)staff.stdin.write(k+'\r')
 for(let i=0;i<250;i++){
 await wait(20)
 let s=buf.replace(/\x1b\[[0-9;?]*[A-Za-z]/g,'').replaceAll('\r','')
 if(pattern.test(s)){buf='';if(!quiet)log('PTY',k,redactCode(s.trim()));return s}
 if(staff.exitCode!==null)break
 }
 throw Error('Staff failed to show '+pattern+' '+redactCode(buf.slice(-350)))
}
async function openStaff(){
 buf=''
 staff=spawn('script',['-qefc','stty cols 160 rows 60; exec node dist/staff/main.js','/dev/null'],{cwd,env:{...env,STAFF_NAME:'s1'}})
 staff.stdout.on('data',x=>buf+=x);staff.stderr.on('data',x=>buf+=x)
 await key(null,/q leave[\s\S]*> /)
}
async function closeStaff(){
 if(staff?.exitCode===null){const exit=once(staff,'close');staff.stdin.write('q\r');log('staff exit',await exit)}
 staff=null
}
async function code(){
 await key('3',/yes\/no/,true);await key('no',/Type new/,true);let s=await key('new',/Press Enter/,true)
 const c=s.match(/[A-Z0-9]{4}(?: [A-Z0-9]{4}){3}/)[0]
 sensitive.add(c);sensitive.add(c.replaceAll(' ',''));await key('',/q leave/,true);log('plain invitation produced')
 return c
}
async function api(p,method,path,body,extra={}){
 const headers={'Client-Version':'0.1.0',...extra}
 if(p?.sessionToken)headers.Authorization='Bearer '+p.sessionToken
 if(body!==undefined)headers['Content-Type']='application/json'
 let r=await fetch(http+path,{method,headers,body:JSON.stringify(body),signal:AbortSignal.timeout(8000)})
 const txt=await r.text(),o=txt?JSON.parse(txt):{}
 const {sessionToken,receipt,...view}=o
 if(sessionToken){ids.add(o.accountId);sensitive.add(sessionToken)}
 if(receipt)sensitive.add(receipt)
 const existing=r.headers.get('existing-account')
 if(existing)sensitive.add(existing)
 log(p?.name||'-',method,path,r.status,view,existing?'Existing-Account present':'')
 return {...o,statusCode:r.status,existing}
}
const get=(p,path)=>api(p,'GET',path),post=(p,path,b)=>api(p,'POST',path,b),put=(p,path,b)=>api(p,'PUT',path,b)
const person=name=>({name,handle:'Lark'+name,installId:randomUUID(),events:[]})
const A=person('Amber'),B=person('Blue'),C=person('Cyan'),D=person('Dusk')
async function reg(p,c,close){
 sensitive.add(p.handle);sensitive.add(p.installId);ids.add(p.installId)
 if(c)sensitive.add(c)
 const r=await api(null,'POST','/v1/accounts',{installId:p.installId,handle:p.handle,declaredAdult:true,clientVersion:'0.1.0',acceptedTermsVersion:'2026-12-01'},{...c?{'Invitation-Code':c}:{},...close?{'Close-Account':close}:{}})
 if(r.sessionToken)Object.assign(p,r)
 return r
}
async function connect(p){
 const w=p.w=new WebSocket(http.replace('http','ws')+'/v1/events',['yaarian.v1',p.sessionToken])
 w.onclose=e=>log('WS closed',p.name,e.code);w.onmessage=e=>{const m=JSON.parse(e.data);p.events.push(m);log('WS',p.name,m.type,m.state?.mutual??'',m.message?.text??'')}
 await new Promise((resolve,reject)=>{w.onopen=resolve;w.onerror=()=>reject(Error('WS '+p.name))})
 log('WS open',p.name,w.protocol)
}
async function profile(p,bio){sensitive.add(bio);return put(p,'/v1/me/profile',{languages:['en'],interests:['chess'],bio})}
async function pair(p,q,action='accept',introPromptId='ask_tea'){
 const r=await post(p,'/v1/friend-requests',{to:q.accountId,introPromptId});assert.ok(r.id)
 await get(q,'/v1/friend-requests')
 const a=await post(q,'/v1/friend-requests/'+r.id+'/actions',{requestId:r.id,action})
 return a.friendship?.id
}
async function message(p,id,text){sensitive.add(text);return post(p,'/v1/friendships/'+id+'/messages',{friendshipId:id,text})}
async function report(p,q,m){const text=m?'Copper evidence':'Violet profile';sensitive.add(text);return post(p,'/v1/reports',{targetAccountId:q.accountId,context:m?'chat':'profile',category:'harassment',text,...m?{messageId:m.id}:{}})}
async function calls(id){
 const callId='call_'+randomBytes(18).toString('base64url'),requestId='treq_'+randomBytes(18).toString('base64url')
 await get(A,'/v1/me/call-settings');await put(A,'/v1/me/call-settings',{receiveCalls:true,quietHours:null})
 const consent='/friendships/'+id+'/call-consent'
 await put(A,'/v1'+consent,{friendshipId:id,enabled:true})
 await put(B,'/v2'+consent,{friendshipId:id,enabled:true})
 await get(A,'/v1'+consent)
 const offer=await get(B,'/v2'+consent)
 if(offer.receipt)await post(B,'/v2'+consent+'/confirm',{receipt:offer.receipt})
 await get(A,'/v3'+consent);await put(A,'/v3'+consent,{friendshipId:id,enabled:true});await post(A,'/v3'+consent+'/confirm',{})
 await post(A,'/v1/calls',{friendshipId:id})
 const cp='/v1/calls/'+callId
 await get(B,cp);for(const action of ['accept','decline','cancel','end'])await post(B,cp+'/actions',{callId,action})
 await post(B,cp+'/token')
 await get(C,'/v1/me/practice');await put(C,'/v1/me/practice',{requestsOn:true})
 await post(A,'/v1/talk-requests',{kind:'practice',to:C.accountId,language:'en',promptId:'practice_together',idempotencyKey:randomUUID()})
 const tp='/v1/talk-requests/'+requestId
 await get(C,'/v1/talk-requests');await get(C,tp)
 for(const action of ['accept','decline','cancel'])await post(C,tp+'/actions',{requestId,action})
 log('calls and talk requests',(await sql.query('SELECT (SELECT count(*) FROM calls) calls, (SELECT count(*) FROM talk_requests) requests')).rows)
}
async function bar(p,action){
 await key(action==='ban'?'x':'s',/Reason: \(Enter/);await key('2',new RegExp('Type '+action));await key(action,/b back:/)
 await get(p,'/v1/me/profile');await get(p,'/v1/account/status');await wait(350);log('WS after',action,p.w.readyState)
 await key('b',/Number to open/);await key('b',/q leave/)
 await key('2',/p previous, b back:/);await key('1',/Type lift/);await key('lift',/p previous, b back:/);await key('b',/q leave/)
 await get(p,'/v1/account/status');await get(p,'/v1/me/profile');await connect(p)
}
async function rehearse(){
 await redis.connect();assert.equal(redis.options.db,9);assert.equal(await redis.dbsize(),0);log('Redis 9 initially empty')
 await admin.connect();await admin.query('CREATE DATABASE yaarian_dress_test');made=true
 await sql.connect()
 log('initial tables',(await sql.query("SELECT count(*) FROM pg_tables WHERE schemaname='public'")).rows)
 assert.equal(await redis.dbsize(),0);running=true
 await start()
 log('migrations',(await sql.query('SELECT count(*),max(filename) FROM schema_migrations')).rows)
 check()
 await openStaff()
 const codes=[]
 for(let i=0;i<5;i++)codes.push((await code()).replaceAll(' ',''))
 await closeStaff()
 await get(null,'/v1/catalog')
 await reg(D);await reg(D,'123456789ABCDEFG');await reg(A,codes[0]);await reg(B,codes[0])
 await reg(B,codes[1]);await reg(C,codes[2]);await reg(D,codes[3])
 const old={...D};await reg(D);await get(old,'/v1/me/profile')
 for(const p of [A,B,C,D]){assert.ok(p.sessionToken);await profile(p,'Moonlit chess with '+p.name)}
 const confirm=await reg(C);if(confirm.existing){const prev={...C};C.handle='LarkMint';await reg(C,null,confirm.existing);await get(prev,'/v1/me/profile');await profile(C,'Moonlit chess with Mint')}
 for(const bio of ['https://example.com','chess@example.org','+1 555 867 5309'])await profile(B,bio)
 await get(A,'/v1/discovery?languages=en');await get(B,'/v1/profiles/'+A.accountId)
 for(const p of [A,B,C,D])await connect(p)
 await wait(300)
 const ab=await pair(A,B);assert.ok(ab)
 await pair(C,D,'decline','voice_later')
 for(const p of [A,B])await get(p,'/v1/friendships')
 const first=await message(A,ab,'Juniper tea')
 await wait(250);await message(B,ab,'Silver coffee');await wait(200);B.w.close();await wait(200)
 await message(A,ab,'Walnut tea');await connect(B);await get(B,'/v1/friendships/'+ab+'/messages')
 for(let i=0;i<4;i++){await message(B,ab,'Silver coffee '+i);if(i<3)await message(A,ab,'Juniper tea '+i)}
 await calls(ab)
 const bc=await pair(B,C);await message(C,bc,'Winter chess')
 await post(B,'/v1/blocks',{accountId:C.accountId});await get(C,'/v1/profiles/'+B.accountId);await message(C,bc,'After block');await get(B,'/v1/friendships')
 await report(B,A,first);await report(A,D)
 await openStaff()
 const list=await key('1',/Number to open/)
 const n=list.match(/(\d+)\. harassment, profile/)[1]
 await key(n,/b back:/);await key('e',/Type empty/);await key('empty',/b back:/);await get(D,'/v1/me/profile')
 await bar(D,'suspend')
 await key('1',/Number to open/);await key(n,/b back:/);await bar(D,'ban')
 await key('1',/Number to open/);await key(n,/b back:/);await key('c',/Result:/);await key('4',/One sentence/);await key('Bio removed in rehearsal.',/Type close/);await key('close',/b back:/)
 await key('b',/Number to open/);await key('1',/b back:/);await key('b',/Number to open/);await key('b',/q leave/)
 await api(A,'DELETE','/v1/account');await wait(250);log('WS after delete',A.w.readyState)
 await get(A,'/v1/me/profile');await get(B,'/v1/friendships');await get(B,'/v1/profiles/'+A.accountId);await get(B,'/v1/friendships/'+ab+'/messages')
 await key('1',/Number to open/);await key('1',/b back:/);await key('b',/Number to open/);await key('b',/q leave/);await closeStaff()
 const next={...person('Aspen'),installId:A.installId};await reg(next);await reg(next,codes[4]);await profile(next,'Autumn chess');await connect(next)
 await get(B,'/v1/friendships');await get(next,'/v1/friendships')
 const live=await pair(next,D);await message(D,live,'Still here after restart')
 const chats=async()=>log('chats',(await sql.query('SELECT id,chat_erased_at,opener_prompt_id,opener_asked_by IS NULL AND opener_language IS NULL AND opener_interest IS NULL clear, (SELECT count(*) FROM messages m WHERE m.friendship_id=f.id) messages FROM friendships f ORDER BY since')).rows)
 await chats();check()
 assert.equal((await sql.query("UPDATE accounts SET closed_at=now()-interval '49 hours' WHERE id=$1 AND status='closed'",[A.accountId])).rowCount,1)
 check()
 for(let i=0;i<75;i++){if((await sql.query('SELECT chat_erased_at FROM friendships WHERE id=$1',[ab])).rows[0].chat_erased_at)break;await wait(1000)}
 await chats();check()
 log('report copy retained',(await sql.query('SELECT evidence_text=$1 AS intact FROM reports WHERE message_id=$2',[first.text,first.id])).rows)
 await openStaff();await key('1',/Number to open/);await key('1',/b back:/);await key('b',/Number to open/);await key('b',/q leave/);await closeStaff()
 log('connected before shutdown',[next,B,C,D].map(p=>p.w.readyState));await stop();await start()
 for(const p of [next,B,C,D]){await get(p,'/v1/me/profile');await connect(p)}
 await get(next,'/v1/friendships/'+live+'/messages');await wait(250);await message(next,live,'Maple on restart');await wait(350)
 check();await stop()
}
async function cleanup(){
 if(staff?.exitCode===null){staff.stdin.write('\x03');await wait(500)}
 await stop()
 if(made){await sql.end();await admin.query('DROP DATABASE yaarian_dress_test');log('dropped yaarian_dress_test')}
 await admin.end()
 if(running){
 const keys=await redis.keys('yaarian:limit:*'),owned=[]
 for(const id of [...ids,'all']){
 const hash=createHash('sha256').update(id).digest('hex')
 for(const op of id==='all'?['registerGlobal']:['register','requests','messages','calls','tokens','reports','events','consentConfirm','discovery','profileReads','sessionRenew','talkRequests','talkActions','talkSettings','accountStatus','accountDeletion','bioWrites']){
 const k='yaarian:limit:'+op+':'+hash
 if(keys.includes(k))owned.push(k)
 }}
 for(const k of owned)await redis.del(k)
 log('Redis 9 deleted by exact name',owned.length,'remaining',await redis.dbsize())
 }
 redis.disconnect()
 const out=fs.readFileSync(serverlog,'utf8');log('server log lines',out.trim().split('\n').length,'sensitive matches',[...sensitive].filter(x=>out.includes(x)).length)
}
rehearse().catch(e=>{console.error(e);process.exitCode=1}).finally(cleanup)
