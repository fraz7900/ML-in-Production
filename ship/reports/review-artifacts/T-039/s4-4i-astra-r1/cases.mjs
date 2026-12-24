import {rig,run,START,ok,phoneFingerprint} from './rig.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
const STOP={mode:'stop'},bad=stderr=>({...ok(),ok:false,code:1,stderr});
const recover=r=>{r.deps.readProcessStartTime=()=>null;return run(STOP,r.deps)};
const key="FAKE_ONE tcp:8081";
for(const fail of [false,true]){
 const r=rig(true);
 r.reply=w=>{if(w.includes('reverse --no-rebind tcp:8081')){
   r.ports.set(key,'tcp:8081');
   if(fail)r.breakNote();
   return bad("adb: error: cannot rebind existing socket\n");
 }};
 await run(START,r.deps);
 assert(r.ports.has(key));
 console.log('1341 writes fail?',fail,'disk',r.disk().phones?.[0].reversePorts,r.lines.slice(-4));
 r.mendNote();const n=r.ops.length;
 console.log('retry',await recover(r),'other mapping survives?',r.ports.has(key),r.ops.slice(n).filter(x=>x.includes('--remove')));
}
for(const failAt of ['connect','CREATE']){
 const r=rig(true);
 r.at=w=>{if(w.startsWith(failAt))throw Error('lost')};
 await run(START,r.deps);
 assert.equal(r.disk().database,r.world.db??undefined);
 console.log('1345',failAt,r.lines.slice(-4),await recover(r),r.world.db);
}
{
 const r=rig(true);r.deps.execLiveKit=async cmd=>cmd==='start'?ok():bad('WARNING: saved log contains 3 lines with a token\nERROR: docker stop did not finish; container abcdef012345');
 await run(START,r.deps);await recover(r);
 console.log('1346',r.lines.filter(x=>x.startsWith('WARNING')));
}
for(const level of [24,29,30,34]){
 const r=rig(true);
 r.reply=w=>w.includes('version.sdk')?ok(String(level)):w.includes('am start')?ok('Starting: Intent\nError: unavailable'):undefined;
 await run(START,r.deps);console.log(level,r.ops.find(x=>x.includes('pm list')),level===29?r.lines.find(x=>x.includes('deletes')):'');
}
{
 const r=rig(false); r.at=async w=>{if(w.includes(' install ')){await Promise.resolve();r.interrupt();r.interrupt()}};
 await run(START,r.deps);console.log('1323',r.lines.filter(x=>x.includes('waiting')));
}
function crash(){
 const r=rig(true),phoneSalt='a'.repeat(32);
 const phones=['FAKE_ONE','FAKE_TWO'].map(serial=>({fingerprint:phoneFingerprint(phoneSalt,serial),appOpened:true,reversePorts:[3000,8081,17880,17881].map(phonePort=>{r.ports.set(serial+' tcp:'+phonePort,'tcp:'+phonePort);return {phonePort,hostPort:phonePort}})}));
 fs.writeFileSync(r.path,JSON.stringify({version:1,startedAt:new Date().toISOString(),phones,phoneSalt,database:'yaarian_e2e_'+'b'.repeat(24),livekitStarted:true,livekitOwner:'a'.repeat(32),backend:{pid:4242,startTime:"1",port:0},metro:{pid:5000,startTime:"2",port:8081}}));
 return r;
}
{
 const r=crash();
 r.reply=w=>w==='devices'?ok('FAKE_TWO\toffline\n'):undefined;
 console.log('missing and offline',await recover(r),r.lines.slice(-3));
 r.reply=w=>w==='devices'?ok('FAKE_TWO\tdevice\n'):undefined;
 console.log('still missing after retry',await recover(r),r.lines.slice(-2));
}
const actions=ops=>ops.filter(x=>/force-stop|--remove/.test(x));
const original=fs.writeFileSync;
for(let at=1;at<=22;at++){
 const r=crash();let i=0;
 fs.writeFileSync=(...args)=>{if(++i>=at)throw Error('full');return original(...args)};syncBuiltinESMExports();
 const c=await recover(r);
 fs.writeFileSync=original;syncBuiltinESMExports();
 const before=actions(r.ops),cut=r.ops.length;
 if(at===7){console.log('1344 failure',c,r.lines);assert(!r.ports.has(key));r.ports.set(key,'tcp:8081')}
 if(at===3)r.acted.add('FAKE_ONE');
 const retry=await recover(r),again=r.ops.slice(cut);
 const repeated=actions(again).filter(x=>before.includes(x));
 assert.equal(retry,0);assert.equal(c,1);
 if(at===7||at===3)console.log('1344 repeated',repeated,'new app or port still there?',r.acted.has('FAKE_ONE')||r.ports.has(key));
 console.log('failed write',at,'first actions',before.length,'repeated',repeated.length,'drop/stop attempts',r.ops.filter(x=>x.startsWith('drop')).length,r.ops.filter(x=>x==='livekit stop').length);
}
{
 const r=crash();r.reply=w=>w==='devices'?ok("FAKE_TWO\tdevice\n"):undefined;
 console.log("one disconnected",await recover(r),r.lines.slice(-3));
}
{
 const r=crash();const a=Promise.withResolvers(),b=Promise.withResolvers();
 r.at=async w=>{if(w.includes('FAKE_ONE shell am force-stop')){a.resolve();await b.promise}};
 const stopping=recover(r);await a.promise;r.interrupt();r.interrupt();
 const next=rig(true);console.log('stop in progress',await run(START,next.deps),await recover(next),next.ops,r.lines.slice(-2));
 b.resolve();console.log('done',await stopping,await recover(next));
}
