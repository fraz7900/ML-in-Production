import {rig,run,START,ok,dir} from './rig.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
const root='../../projects/yaarian/scripts/'
const {withBackend,within}=await import(root+'e2e-backend.ts')
const {writeRunNote}=await import(root+'phone-test-cleanup.ts')
const f=async()=>{}
if(!process.argv.includes('--cut')){
const deferred=Promise.withResolvers()
assert.equal(within(deferred.promise),deferred.promise)
let seen=false
const task=withBackend(f,{createAdminClient:()=>({connect:f,query:async()=>{seen=true;await deferred.promise},end:f}),spawnImpl:()=>{throw Error('unexpected spawn')}})
await new Promise(d=>setTimeout(d,25));assert(seen)
deferred.reject(Object.assign(Error('DB refused'),{code:'55006'}))
await assert.rejects(task,e=>{console.log('nonphone refusal',e.message,e.cause.message);return true})
process.env.YAARIAN_E2E_BASE_URL='http://127.0.0.1:45971'
await withBackend(async base=>assert.equal(base.port,'45971'),{createAdminClient:()=>assert.fail()})
delete process.env.YAARIAN_E2E_BASE_URL
}
for(const phase of ['normal','fail launch','timed out listing packages','timed out launching','ctrlc installing','cable out','ctrlc twice','cut']){
 if(process.argv.includes('--cut')&&phase!=='cut')continue
 const r=rig(phase!=='ctrlc installing');let clean=false,failed=false,n=0
 r.at=w=>{
  if(w==='measure'){clean=true;if(phase==='ctrlc twice'){r.interrupt();r.interrupt()}}
  if(w.includes(' install ')&&phase==='ctrlc installing')r.interrupt()
  if(w.includes('am force-stop')&&clean)assert(!r.world.backend)
 }
 r.reply=w=>{
  if(phase==='fail launch'&&w.includes('am start'))return ok('Starting: Intent\nError: Activity not started')
  if(clean&&phase==='cable out'&&w.includes('FAKE_ONE'))return {...ok(),ok:false,code:1,stderr:'device not found'}
  if(phase.startsWith('timed')&&(failed||w.includes(phase.endsWith('launching')?'am start':'pm list'))&&w.includes('FAKE_ONE')){
    failed=true;n++;return {...ok(),ok:false,timedOut:true,code:1}
  }
 }
 let snapshot
 let maps
 if(phase==='cut')r.deps.measureStep=async()=>{snapshot=r.disk();maps=[...r.ports];return 'not_measured'}
 const c=await run(START,r.deps)
 console.log(phase,c,'timeouts',n,'end',r.lines.at(-1),'force-stops',r.ops.filter(x=>x.includes('force-stop')).length)
 if(phase==='cut'){
   r.deps.readProcessStartTime=()=>null
   writeRunNote(r.path,snapshot)
   for(const [key,target] of maps)r.ports.set(key,target)
   const orig=fs.writeFileSync;let i=0
   fs.writeFileSync=(...args)=>{if(++i===22)throw Error('full');return orig(...args)};syncBuiltinESMExports()
   const end=await run({mode:'stop'},r.deps)
   fs.writeFileSync=orig;syncBuiltinESMExports()
   console.log('last single write failure',i,end,r.lines.at(-1));assert.equal(i,23);assert.equal(end,0)
 }
}
{
 const r=rig(true),gate=Promise.withResolvers(),waiting=Promise.withResolvers()
 const timer=globalThis.setTimeout
 let expire
 globalThis.setTimeout=(fn,ms,...args)=>{if(ms===75000)expire=fn;return timer(fn,ms,...args)}
 r.at=async w=>{if(w.includes('FAKE_TWO reverse --remove tcp:17881')){expire();await gate.promise}}
 r.deps.print=line=>{r.lines.push(line);if(line.startsWith('Waiting for a command'))waiting.resolve()}
 const c=run(START,r.deps);await waiting.promise
 r.interrupt();r.interrupt()
 const other=rig(true)
 assert.equal(await run(START,other.deps),1);assert.deepEqual(other.ops,[])
 gate.resolve()
 console.log('expired removal',await c,r.lines.filter(x=>x.includes('waiting for a command')),r.disk().phones[1].reversePorts)
 globalThis.setTimeout=timer
}
