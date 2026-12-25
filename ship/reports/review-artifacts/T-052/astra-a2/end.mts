import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import { isolatedDatabase } from '../../projects/yaarian/services/backend/src/test-db.ts'
import { buildApp, startServer } from '../../projects/yaarian/services/backend/src/app.ts'
import { idleMedia } from '../../projects/yaarian/services/backend/src/pair-lock-harness.ts'
import { callPeople } from '../../projects/yaarian/services/backend/src/test-call-ends.ts'
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_a2_test')
const s=await isolatedDatabase()
const {pool,redisPrefix}=s
const media={...idleMedia,close:async()=>{await wait(250)}}
const app=buildApp({pool,redisPrefix,config:{...s.config,CALL_RING_TIMEOUT_SECONDS:60},media,maintenance:true})
const p=callPeople(app,pool)
try {
 const port=await startServer(app,0)
 for(let i=0;i<6;i++){
  for(const how of ['block','delete']){
   const {caller,callee,id}=await p.friendCall('accepted')
   const ws=new WebSocket('ws://127.0.0.1:'+port+'/v1/events',['yaarian.v1',callee.sessionToken])
   try {
    await new Promise((ok,bad)=>{ws.onopen=ok;ws.onerror=bad})
    await wait(35)
    const got=new Promise(resolve=>{ws.onmessage=e=>{const frame=JSON.parse(e.data);if(frame.type==='call.ended'&&frame.callId===id)resolve(frame.reason)}})
    const act=Promise.resolve(how==='block'?p.block(caller,callee):p.send('DELETE','/v1/account',caller))
    const reason=await Promise.race([got,wait(2500,null,{ref:false})])
    assert.equal(reason,'hangup')
    await wait(320)
    const start=performance.now()
    const end=await p.action(callee,id,'end')
    console.log(how,'after hangup event',end.statusCode,Math.round(performance.now()-start),'ms')
    assert.equal((await act).statusCode,how==='block'?204:200)
    assert.equal(end.statusCode,200)
   } finally {ws.close()}
  }
 }
} finally {await app.close();await s.close()}
