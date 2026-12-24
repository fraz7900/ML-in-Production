import {it, expect, vi} from 'vitest';
import {recordingPool,expectEraLimitsWithin} from './recording-pool.js';
import {enforceEraBarrier} from './consent/era.js';

it('real barrier with two checkouts and a discarded first checkout, varying integer ticks',async()=>{
 let now=123000;
 const clock=vi.spyOn(Date,'now').mockImplementation(()=>now);
 try {
 for(let i=0;i<500;i++){
   let n=0;
   const rec=recordingPool({async connect(){
     n++; now += n===1 ? 600 : n===2 && i%2 ? 50 : 0;
     return {release(){},async query(sql){now+=i%3; return {rows:[{era:"1"}]}}};
   }});
   const pool=new Proxy(rec.pool,{get(target,k){
     if(k==="connect")return async()=>{
       if(i%4===0 && !n)(await target.connect()).release();
       return target.connect();
     };
     return target[k];
   }});
   await enforceEraBarrier(pool,2,{lockTimeoutMs:1500});
   expect(n).toBe(i%4===0 ? 3 : 2);
   expectEraLimitsWithin(rec.checkouts,1500);
   const last=rec.checkouts.at(-1);
   const idx=last.findIndex(sql=>sql.includes("set_config('lock_timeout'"));
   last[idx]=last[idx].replace(/\[.*$/, '["1500ms","1750ms"]');
   expect(()=>expectEraLimitsWithin(rec.checkouts,1500)).toThrow();
 }
 } finally{clock.mockRestore()}
});
