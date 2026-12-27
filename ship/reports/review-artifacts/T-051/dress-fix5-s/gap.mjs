import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const {MODE:m,VERSION:v}=process.env;
const replace=(s,a,b)=>{if(s.split(a).length!==2)throw Error('drift '+a);return s.replace(a,()=>b)};
export default {test:{testTimeout:15000,hookTimeout:15000},plugins:[{name:'gap',enforce:'pre',transform(src,id){
  if(id.endsWith('/backend/src/upgrade.test.ts')){
    src=execFileSync('git',['show',v+':projects/yaarian/services/backend/src/upgrade.test.ts'],{encoding:'utf8'});
    const hash=createHash('sha256').update(src).digest('hex');
    const start='client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);';
    src=replace(src,start,`
      app.server.once("connection",socket=>{
        const begin=performance.now();
        socket.once("close",()=>console.error("PROBE closed since accept",performance.now()-begin));
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,600);
        console.error("PROBE gap",performance.now()-begin);
      });
      ${start}`);
    if(v!=='HEAD')src=replace(src,'expect(after).toBeGreaterThan','console.error("PROBE after",after); expect(after).toBeGreaterThan');
    return src+'\nconsole.error("TEST '+v+' '+m+' '+hash+'");';
  }
  if(id.endsWith('/backend/src/app.ts')){
    return replace(src,'socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());',`
       const arm=performance.now();
       const limit=${m==='gapEarly'?'2200':'upgradeLimitMs'};
       console.error("PROBE armed",limit);
       socket.setTimeout?.(limit,()=>{console.error("PROBE fired after",performance.now()-arm);socket.destroy()});`)+
       '\nconsole.error("LOADED '+m+' app.ts");';
  }
}}]};
