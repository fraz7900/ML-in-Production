import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const {MODE:mode,VERSION:v}=process.env;
const m=mode.replace(/Early$/,'');
const one=(s,a,b)=>{if(s.split(a).length!==2)throw Error('drift '+a);return s.replace(a,()=>b)};
const stall='Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,600); console.error("PROBE stalled '+m+'",performance.now());';
export default {test:{testTimeout:15000,hookTimeout:15000},plugins:[{name:'timing',enforce:'pre',transform(src,id){
 if(id.endsWith('/backend/src/upgrade.test.ts')){
   src=execFileSync('git',['show',v+':projects/yaarian/services/backend/src/upgrade.test.ts'],{encoding:'utf8'});
   const hash=createHash('sha256').update(src).digest('hex');
   const start='client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);';
   if(m.startsWith('gap'))src=one(src,start,'app.server.once("connection",()=>{'+stall+'});'+start);
   if(m==='missing')src=one(src,start,'app.server.once("connection",socket=>{console.error("PROBE no request");setTimeout(()=>socket.destroy(),3000)}); client(await startServer(app, 0), "", false);');
   if(m==='late')src=one(src,start,'const delayed=client(await startServer(app, 0), "", false);setTimeout(()=>{'+stall+' delayed.socket.write(upgradeRequest("/v1/test-stuck"));},700);');
   if(m==='opus')src=one(src,start,'app.server.once("upgrade",()=>{'+stall+'});'+start);
   if(m==='before')src=one(src,start,start+stall);
   if(m.startsWith('at')||m==='duringEarly'){
     const seq='await waitForAcceptance(app);\n    await pause(500);';
     src=one(src,seq,'await waitForAcceptance(app);setTimeout(()=>{'+stall+'},'+(m==='duringEarly'?200:m.slice(2))+');await pause(500);');
   }
   src=one(src,'expect(performance.now() - armedAt)', 'console.error("PROBE measured",performance.now()-armedAt);expect(performance.now() - armedAt)');
   return src+'\nconsole.error("TEST '+v+' '+mode+' '+hash+'");';
 }
 if(id.endsWith('/backend/src/app.ts')){
   const limit=mode.endsWith('Early')?'2200':m==='short'?'370':'upgradeLimitMs';
   const code=(m==='beforeArm'?stall:'')+(m==='zeroFirst'?'console.error("PROBE zero",socket.setTimeout(0)===socket);'+stall:'')+
    'const arm=performance.now();'+(m==='never'?'console.error("PROBE omitted")':
    'const result=socket.setTimeout?.('+limit+',()=>{console.error("PROBE fired",performance.now()-arm);socket.destroy()});'+
    (m==='afterArm'?stall:'')+'console.error("PROBE arm",arm,'+limit+',result===socket);');
   return one(src,'socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());',code)+'\nconsole.error("LOADED '+mode+' app.ts");';
 }
}}]};
