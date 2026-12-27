import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const {MODE:m,VERSION:v}=process.env;
const one=(s,a,b)=>{if(s.split(a).length!==2)throw Error('drift '+a);return s.replace(a,()=>b)};
const stall='Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,600); console.error("PROBE stalled '+m+'",performance.now());';
export default {test:{testTimeout:15000,hookTimeout:15000},plugins:[{name:'timing',enforce:'pre',transform(src,id){
 if(id.endsWith('/backend/src/upgrade.test.ts')){
   src=execFileSync('git',['show',v+':projects/yaarian/services/backend/src/upgrade.test.ts'],{encoding:'utf8'});
   const hash=createHash('sha256').update(src).digest('hex');
   const start='client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);';
   if(m.startsWith('gap'))src=one(src,start,'app.server.once("connection",()=>{'+stall+'});'+start);
   if(m==='missing')src=one(src,start,'app.server.once("connection",socket=>{console.error("PROBE no request");setTimeout(()=>socket.destroy(),3000)}); client(await startServer(app, 0), "", false);');
   if(m==='before')src=one(src,start,start+stall);
   if(m.startsWith('at')||m==='duringEarly'){
     const seq='await waitForAcceptance(app);\n    await pause(500);';
     src=one(src,seq,'await waitForAcceptance(app);setTimeout(()=>{'+stall+'},'+(m==='duringEarly'?200:m.slice(2))+');await pause(500);');
   }
   if(v==='HEAD')src=one(src,'upgradedAt = performance.now();','upgradedAt = performance.now();console.error("PROBE sample",upgradedAt);');
   if(src.includes('expect(after).toBeGreaterThan'))src=one(src,'expect(after).toBeGreaterThan','console.error("PROBE after",after);expect(after).toBeGreaterThan');
   return src+'\nconsole.error("TEST '+v+' '+m+' '+hash+'");';
 }
 if(id.endsWith('/backend/src/app.ts')){
   const limit=({gapEarly:2200,early:2200,duringEarly:2200,short:370,disabled:0,lateEarly:2390})[m]??'upgradeLimitMs';
   return one(src,'socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());',
    'const arm=performance.now(); socket.setTimeout?.('+limit+',()=>{console.error("PROBE fired",performance.now()-arm);socket.destroy()});'+
    (m==='afterArm'?stall:'')+'console.error("PROBE arm",arm,'+limit+');')+'\nconsole.error("LOADED '+m+' app.ts");';
 }
}}]};
