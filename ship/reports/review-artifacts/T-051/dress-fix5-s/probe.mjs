import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import astra from './astra.mjs';
import opus from './opus.mjs';
import reuse from './reuse.mjs';
import left from './left-timer.mjs';
const {MODE:m,VERSION:v,AT}=process.env;
const replace=(s,a,b)=>{if(s.split(a).length!==2)throw Error('drift '+a);return s.replace(a,()=>b)};
const base=({reuse,http500:reuse,left_timer:left,short_yes:opus,early2300:opus,early450:opus,first500:opus})[m]??astra;
export default {test:astra.test,plugins:[{name:'dress5s',enforce:'pre',transform(src,id){
  const file=id.split('/services/backend/src/')[1];
  if(!file)return;
  if(file.endsWith('.test.ts')){
    src=execFileSync('git',['show',v+':projects/yaarian/services/backend/src/'+file],{encoding:'utf8'});
    const hash=createHash('sha256').update(src).digest('hex');
    const start='client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);';
    const pause='await pause(500);';
    const wait='await waitForAcceptance(app);';
    if(['first','preaccept'].includes(m)){
      src=replace(src,start+'\n    '+wait,`${start}
        const pending=waitForAcceptance(app);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,600);
        console.error("PROBE preaccept 600",acceptedConnections.get(app));
        await pending;
        console.error("PROBE accepted",acceptedConnections.get(app));`);
    }
    if(AT!==undefined){
      const spot=m==='stall'?wait:start;
      src=replace(src,spot+'\n    '+(spot===wait?pause:wait),`${spot}
        const begin=performance.now();
        setTimeout(()=>{const elapsed=performance.now()-begin;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,600);
          console.error("PROBE stall at",elapsed,"for",performance.now()-begin-elapsed);
        },${Number(AT)});
        ${spot===wait?pause:wait}`);
    }
    if(src.includes('const acceptedAt = new Promise<number>')){
      const expr='expect(performance.now() - await acceptedAt)';
      src=replace(src,expr,'const elapsed=performance.now() - await acceptedAt; console.error("PROBE elapsed",elapsed); expect(elapsed)');
    }
    if(file==='talk/accept-beside.test.ts'){
      const point='const current = await waitingFor(as);';
      src=replace(src,point,point+' if(name==="slow_yes" && current.length) console.error("PROBE slow_yes",current);');
    }
    return src+'\nconsole.error("TEST '+v+' '+m+' '+file+' '+hash+'");';
  }
  if(['limit2400','never'].includes(m)&&file==='app.ts'){
    return replace(src,'socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());',
      'console.error("PROBE arm '+m+'");socket.setTimeout?.('+(m==='never'?0:2400)+',()=>{console.error("PROBE timeout");socket.destroy()});');
  }
  if(['clean','first','preaccept','stall','clientstall'].includes(m))return;
  const out=base.plugins[0].transform(src,id);
  if(out!==undefined&&out!==src)return out+'\nconsole.error("LOADED '+m+' '+file+'");';
}}]};
