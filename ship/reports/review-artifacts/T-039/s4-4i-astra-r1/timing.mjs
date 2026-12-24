import {rig,run,START,ok} from './rig.mjs';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const STOP={mode:'stop'};
for(const wait of ['CREATE','DROP','measure','--remove tcp:17881']){
 const a=rig(true),other=rig(true),hit=Promise.withResolvers(),release=Promise.withResolvers();
 let expired,seen=false;
 const timer=globalThis.setTimeout;
 globalThis.setTimeout=(fn,ms,...args)=>{if(ms===75000)expired=fn;return timer(fn,ms,...args)};
 a.at=async w=>{
  if(seen||!w.includes(wait))return;
  seen=true;
  if(wait.startsWith('--'))expired();
  hit.resolve();
  await release.promise;
 };
 const task=run(START,a.deps);await hit.promise;
 await new Promise(done=>setImmediate(done));
 if(wait.startsWith('--'))await new Promise(done=>timer(done,30));
 a.interrupt();a.interrupt();
 const old=a.disk();delete old.runner;writeFileSync(other.path,JSON.stringify(old));
 const next=rig(true);
 console.log(wait,a.lines.slice(-3),'other folder stop/start',await run(STOP,other.deps),await run(START,next.deps),'sent',other.ops,next.ops);
 assert(!other.ops.length&&!next.ops.length);
 release.resolve();console.log('end',await task,'then retry',await run(STOP,{...a.deps,readProcessStartTime:()=>null}));
 globalThis.setTimeout=timer;
}
{
 const r=rig(true);let cleaning=false;
 const counts=[];
 r.at=w=>{if(w==='measure'){cleaning=true;r.interrupt()}};
 r.reply=w=>{if(cleaning){counts.push(r.lines.at(-1));return {...ok(),ok:false,timedOut:true,code:1}}};
 await run(START,r.deps);
 console.log('60 s timeout model',counts.length,'calls with last line',Array.from(new Set(counts)),r.lines.slice(-2));
}
for(const state of ['','FAKE_ONE\toffline','FAKE_ONE\tno permissions','FAKE_ONE\tunauthorized','FAKE_ONE\tdevice']){
 const r=rig(true);r.reply=w=>w==='devices'?ok(state):undefined;await run(START,r.deps);console.log(r.lines);
}
{
 const r=rig(true); const c=await run(START,r.deps);console.log(c,r.lines,'repeat',await run(START,r.deps),await run(STOP,r.deps));
}
