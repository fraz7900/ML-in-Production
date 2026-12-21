// Run from repo root with Node 24 after npm ci in projects/yaarian.
// Exercise the checked-in Vitest callbacks with isolated, no-network test doubles.
const fs = require('node:fs'), assert = require('node:assert/strict')
const {test} = require('node:test')
const ts = require(process.cwd()+'/projects/yaarian/node_modules/typescript')
const path = 'projects/yaarian/services/backend/'
const source = fs.readFileSync(path+'src/webhook-stack.test.ts','utf8')
const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
function fixture(mode) {
 const cases=[], before=[], calls=[]
 const describe=(_,fn)=>fn()
 describe.skipIf=skip=>skip?()=>{}:describe
 const expect=value=>({
   toEqual:w=>assert.deepEqual(value,w), toBe:w=>assert.equal(value,w),
   toBeGreaterThan:w=>assert.ok(value>w),
   rejects:{toThrow:()=>assert.rejects(value)}
 })
 const sockets=['socket:[101]','socket:[102]','== tcp','header','0: 0100007F:6CE8 0 0A a b c d e 101','== tcp6','header','== udp','header','0: 0100007F:6CEA 0 07 a b c d e 102','== udp6','header'].join('\n')
 const imports={
   vitest:{describe,it:(name,fn)=>cases.push({name,fn}),expect,beforeAll:fn=>before.push(fn),afterEach(){},afterAll(){}},
   'node:child_process':{execFile:async (_,args)=>{
      if(args[0]==='ps')return {stdout:mode==='missing'?'':'fixture'}
      if(!args[1])throw Error('no container')
      return {stdout:sockets}
   }},
   'node:util':{promisify:fn=>fn},
   'node:os':{networkInterfaces:()=>mode==='none'?{}:{eth:[{family:'IPv4',internal:false,address:'fixture'}]}},
   'node:net':{connect(){calls.push('connect');return {destroy(){},on(event,fn){
     if(event===mode)queueMicrotask(()=>fn(Object.assign(Error(),{code:'EACCES'})))
   }}}},
   'livekit-server-sdk':{
     AccessToken:class{addGrant(){} toJwt(){return 'fixture'}},
     RoomServiceClient:class{async listRooms(){calls.push('list');return []} async createRoom(){calls.push('create')}}
   },
   '@livekit/rtc-node':{Room:class{async connect(){calls.push('join');throw Error('local SDK initialization failed')} async disconnect(){}}},
   './test-db.js':{isolatedDatabase:async()=>({config:{},pool:{query:async()=>({rows:[{kind:'room_started',state:'done'}]})}})},
   './config.js':{readConfig:x=>x},
   './app.js':{buildApp:({log})=>({ready:async()=>log('"livekit_event_ignored"'),close:async()=>{}})}
 }
 const env={YAARIAN_WEBHOOK_STACK:'yaarian-r144a',YAARIAN_LK_PORT:'27880',YAARIAN_LK_UDP:'27882',YAARIAN_WEBHOOK_PORT:'28081'}
 new Function('require','exports','process',js)(id=>imports[id]??require(id),{},{env})
 return {calls,before,run:part=>cases.find(c=>c.name.includes(part)).fn()}
}
test('2401 public implementation notes contain no non-loopback IPv4 address',()=>{
 const notes=fs.readFileSync(path+'docs/join-check.md','utf8').split('## Implementation notes (1g-ii)')[1]
 assert.equal((notes.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g)??[]).filter(ip=>!ip.startsWith('127.')).length,0)
})
for(const mode of ['none','timeout','error','connect'])test('2402 reject inconclusive negative check or success: '+mode,async()=>{
 const f=fixture(mode)
 await assert.rejects(f.run('binds every'))
})
test('2403 local SDK failure is not an admission refusal',async()=>{
 const f=fixture('none')
 await f.before[0]()
 await assert.rejects(f.run('refuses a join'))
})
test('2404 unrelated count and existing row without any delivery cannot prove a 204',async()=>{
 const f=fixture('none')
 for(const hook of f.before)await hook()
 await assert.rejects(f.run('accepts LiveKit'))
})
test('2405 missing Compose project must stop all clients before use',async()=>{
 const f=fixture('missing')
 try{await f.before[0]()}catch{return}
 await assert.rejects(f.run('binds every'))
 await f.run('refuses a join').catch(()=>{})
 assert.deepEqual(f.calls,[])
})
