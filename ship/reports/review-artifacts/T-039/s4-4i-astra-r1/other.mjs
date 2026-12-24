import './rig.mjs';
import {EventEmitter} from 'node:events';
import assert from 'node:assert/strict';
const {withBackend}=await import('../../projects/yaarian/scripts/e2e-backend.ts');
for(const failure of ['none','connect','query','scenario']){
 const ops=[];
 try{
 await withBackend(async()=>{ops.push('scenario');if(failure==='scenario')throw Error('scenario failed')},{
 createAdminClient:()=>({connect:async()=>{if(failure==='connect')throw Error('offline')},query:async sql=>{ops.push(sql.split(' ')[0]);if(failure==='query')throw Error('query')},end:async()=>ops.push('end')}),
 spawnImpl:(cmd,args,{env})=>{
 const {LIVEKIT_URL,WARMUP_MIN_MESSAGES_EACH,WARMUP_MIN_AGE_HOURS,CALL_RING_TIMEOUT_SECONDS,LIVEKIT_TOKEN_TTL_SECONDS}=env;
 assert.deepEqual([LIVEKIT_URL,WARMUP_MIN_MESSAGES_EACH,WARMUP_MIN_AGE_HOURS,CALL_RING_TIMEOUT_SECONDS,LIVEKIT_TOKEN_TTL_SECONDS],['ws://localhost:7880','2','24','2',undefined]);
 const child=Object.assign(new EventEmitter(),{pid:45463,exitCode:null,signalCode:null,kill(){ops.push('kill');child.emit('exit',0)}});return child;
 }});
 }catch(e){if(failure==='none'||e.name==='AssertionError')throw e;ops.push(e.message)}
 console.log(failure,ops);
}
process.env.YAARIAN_E2E_BASE_URL='http://127.0.0.1:45464';
await withBackend(async base=>console.log('external',base.port),{createAdminClient:()=>assert.fail(),spawnImpl:()=>assert.fail()});

