import {rig,run,START,dir,ok,phoneFingerprint} from './rig.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {syncBuiltinESMExports} from 'node:module'
const root='../../projects/yaarian/scripts/'
const {createDefaultDeps,defaultExecAdb}=await import(root+'phone-call-test.ts')
const {writeRunNote,dropIsolatedDatabase}=await import(root+'phone-test-cleanup.ts')
const {startMetroProcess}=await import(root+'phone-test-servers.ts')
const {withBackend}=await import(root+'e2e-backend.ts')
const stop=r=>{r.deps.readProcessStartTime=()=>null;return run({mode:'stop'},r.deps)}
const key='FAKE_ONE tcp:8081',bad=stderr=>({...ok(),ok:false,code:1,stderr})
const acts=ops=>ops.filter(w=>/force-stop|--remove/.test(w))
const log=(...x)=>console.log(...x)
function crash(state='made',num=2){
 const r=rig(true),phoneSalt='f'.repeat(32)
 const phones=['FAKE_ONE','FAKE_TWO'].slice(0,num).map(s=>({fingerprint:phoneFingerprint(phoneSalt,s),appState:state,appOpened:true,reversePorts:[3000,8081,17880,17881].map(p=>{r.ports.set(s+' tcp:'+p,'tcp:'+p);return {phonePort:p,hostPort:p,state}})}))
 writeRunNote(r.path,{version:1,startedAt:'before',phoneSalt,phones})
 return r
}
const factory=createDefaultDeps()
if(!process.argv.includes('--rest')){
assert.equal(factory.lockName,'computer')
for(const mode of ['run','stop'])for(const sig of ['SIGHUP','SIGTERM']){
 const r=mode==='run'?rig(true):crash(),other=crash(),empty=rig(true)
 r.deps.onSigint=factory.onSigint
 let sent=false
 r.at=async w=>{
   if(w==='measure')process.emit(sig)
   if(!sent&&w.includes('--remove')){
     sent=true;process.emit(sig)
     assert.equal(await run(START,other.deps),1);assert.equal(await stop(other),1);assert.equal(await run(START,empty.deps),1)
     assert(other.lines.every(x=>x.includes('pgrep -af')))
     assert(empty.lines[0].includes('Wait for it, or'))
     assert.deepEqual(other.ops,[])
   }
 }
 const code=await (mode==='run'?run(START,r.deps):stop(r))
 assert(sent&&r.disk().stopped&&r.ports.size===0)
 assert.equal(await stop(empty),0)
 log(mode,sig,'modeled exclusion, retry, hints',code)
}
for(const why of ['refused','lost refusal','different','LK failure']){
 const r=rig(true)
 if(why==='LK failure')r.deps.execLiveKit=async c=>c==='stop'?bad('failed'):ok()
 r.reply=w=>{if(w.includes('--no-rebind tcp:8081')){
   r.ports.set(key,why==='different'?'tcp:9999':'tcp:8081')
   if(why==='refused')r.breakNote()
   return bad(why==='refused'||why==='LK failure'?'adb: error: cannot rebind existing socket':'adb: error: closed')
 }}
 await run(START,r.deps)
 const kept=r.ports.has(key),disk=r.disk()
 r.mendNote();r.deps.execLiveKit=async()=>ok()
 log('1341',why,'survives run?',kept,'disk',disk.phones?.[0].reversePorts,'stop',await stop(r),'survives?',r.ports.has(key),acts(r.ops))
}
const orig=fs.writeFileSync
for(const permanent of [true,false])for(let k=1;k<=22;k++){
 const r=crash();let i=0
 fs.writeFileSync=(...args)=>{if(++i===k||permanent&&i>k)throw Error('full');return orig(...args)};syncBuiltinESMExports()
 const first=await stop(r)
 fs.writeFileSync=orig;syncBuiltinESMExports()
 const done=acts(r.ops)
 for(const op of done)if(op.includes('--remove'))r.ports.set(op.split(' ')[1]+' '+op.split(' ').at(-1),op.split(' ').at(-1))
 if(k===2&&permanent)log('1443',r.lines.at(-1))
 r.ops.length=0;await stop(r)
 assert.equal(first,!permanent&&k===22?0:1);assert.equal(acts(r.ops).filter(x=>done.includes(x)).length,0)
}
log('1344 stop 44 cuts passed')
}
const originalWrite=fs.writeFileSync
for(const which of ['all','last port only','one then crash']){
 const r=rig(true);let cleaning=false,snapshot
 r.at=w=>{
   if(w==='measure')cleaning=true
   if(!cleaning)return
   if(which==='all')r.breakNote()
   if(which==='last port only'&&w.includes('FAKE_ONE reverse --list')&&r.ports.size===1)r.breakNote()
   if(which==='one then crash'&&w.includes('FAKE_TWO shell am force-stop'))snapshot=r.disk()
 }
 if(which==='one then crash'){
   let failed=false
   fs.writeFileSync=(...a)=>{if(cleaning&&!failed){failed=true;throw Error('one failure')}return originalWrite(...a)};syncBuiltinESMExports()
 }
 await run(START,r.deps)
 fs.writeFileSync=originalWrite;syncBuiltinESMExports()
 r.at=()=>{};r.mendNote();if(snapshot)writeRunNote(r.path,snapshot)
 const s=snapshot?'FAKE_TWO':'FAKE_ONE'
 r.acted.add(s);r.ports.set('FAKE_ONE tcp:3000','tcp:45971')
 r.ops.length=0
 log('run note',which,r.disk().phones.map(p=>[p.appState,p.reversePorts.length]),r.lines.slice(-2),'retry',await stop(r),acts(r.ops))
}
if(process.argv.includes('--writes'))process.exit(0)
for(const mode of ['run','stop']){
 const r=mode==='run'?rig(true):crash()
 let clean=mode==='stop',count=0
 r.at=w=>{if(w==='measure'){clean=true;r.interrupt()}}
 r.reply=w=>{if(clean&&w.startsWith('-s FAKE_ONE')){count++;return {...bad(''),timedOut:true}}}
 await (mode==='run'?run(START,r.deps):stop(r))
 log('silent',mode,count,r.lines.filter(x=>x.includes('Cleaning')||x.includes('does not answer')).slice(0,5),r.disk().phones[0].reversePorts)
 assert.equal(count,1)
 // As requested on screen, close app and disconnect, then reconnect for recovery. Another tool rebinds 8081.
 r.ports.clear();r.ports.set(key,'tcp:8081');r.ops.length=0
 r.reply=w=>w.includes('pidof')?bad(''):undefined
 log('silent retry',await stop(r),acts(r.ops),'replacement survives?',r.ports.has(key))
}
{
 const r=crash()
 r.reply=w=>w==='devices'?ok('FAKE_TWO\toffline\n'):undefined
 log('1462 missing + offline',await stop(r),r.lines.at(-1))
 r.reply=w=>w==='devices'?ok('FAKE_TWO\tdevice\n'):undefined
 log('1462 missing',await stop(r),r.lines.at(-1))
}
for(const why of ['running','closed','terminated','no executable']){
 const r=crash('closing',1);r.ports.clear();r.acted.add('FAKE_ONE')
 let result
 r.reply=async w=>{if(w.includes('pidof'))return result=why==='running'?ok('457'):why==='closed'?bad(''):why==='terminated'?await defaultExecAdb(process.execPath,['-e','process.kill(process.pid,"SIGTERM")']):await defaultExecAdb(dir+'/never-existed',[])}
 log('pidof',why,await stop(r),result,r.lines.at(-1))
}
for(const code of ['55006','42501','08006','57P01','EPIPE','42P04']){
 const r=rig(true)
 r.at=w=>{if(w.startsWith('CREATE'))throw Object.assign(Error('test'),{code})}
 if(code==='42P04')r.deps.execLiveKit=async c=>c==='stop'?bad('failed'):ok()
 await run(START,r.deps)
 log(code,r.lines.find(x=>x.startsWith('Step 3')),r.disk().database,code==='42P04'?await stop(r):'',r.ops.filter(x=>x.startsWith('drop')))
}
for(const q of ['CREATE','DROP','LATE']){
 const r=rig(true),release=Promise.withResolvers()
 let name,exists=false
 r.deps.runWithBackend=(cb,o)=>{
  assert.equal(o.dbTimeoutMs,10000)
  return withBackend(cb,{...o,dbTimeoutMs:15,createAdminClient:()=>({connect:async()=>{},end:async()=>{},query:async sql=>{
    name=sql.split('"')[1]
    if(sql.startsWith(q==='LATE'?'CREATE':q)){r.interrupt();r.interrupt();await release.promise}
    exists=sql.startsWith('CREATE')
  }}),spawnImpl:()=>{throw Error('no server')}})
 }
 await run(START,r.deps);assert.equal(r.disk().database,name)
 if(q!=='LATE'){release.resolve();await Promise.resolve()}
 r.deps.dropDatabase=async db=>{assert.equal(db,name);exists=false}
 log(q,'retry',await stop(r),r.lines.slice(-2))
 release.resolve();await Promise.resolve()
 log('after settlement exists?',exists,'note',r.disk().stopped)
}
await assert.rejects(dropIsolatedDatabase('yaarian_e2e_'+'b'.repeat(24),()=>({connect:async()=>{},query:()=>new Promise(()=>{}),end:()=>new Promise(()=>{})}),15))
for(const phase of ['ready','early','slow','written']){
 const r=rig(true),bin=dir+'/double-'+phase
 fs.writeFileSync(bin,'#!/bin/sh\necho "ERROR  FAKE_ONE" >&2\n'+(phase==='early'?'exit 1':'exec sleep 2')+'\n',{mode:0o700})
 r.deps.metroLogPath=phase==='written'?dir+'/tail.log':dir
 r.deps.startMetro=o=>startMetroProcess(['ready','written'].includes(phase)?45972:45973,{...o,metroBin:bin,readyTimeoutMs:phase==='slow'?35:500})
 await run(START,r.deps)
 log('log',phase,r.lines.filter(x=>x.includes('Metro')))
 if(phase==='written')log(fs.readFileSync(r.deps.metroLogPath,'utf8'))
}
