import * as s from '@yaarian/shared'
import assert from 'node:assert/strict'
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
for(let i=0;i<64;i++){
 const body='a'.repeat(341)+alphabet[i]
 const decoded=Buffer.from(body,'base64url')
 assert.equal(decoded.length,256)
 const canonical=decoded.toString('base64url')===body
 assert.equal(canonical,i%16===0)
 assert.equal(s.ConsentReceipt.safeParse('cr1_'+body).success,canonical)
}
const receipt='cr1_'+Buffer.alloc(256).toString('base64url')
const friendshipId='fshp_'+'s'.repeat(22), eventId='evt_'+'e'.repeat(22)
for(const mine of [true,false])for(const mutual of [true,false])for(const warmedUp of [true,false]){
 const offer={friendshipId,mine,mutual,warmedUp,receipt}
 const valid=(!mutual||mine)&&(!mine||warmedUp)
 const frame={v:2,type:'consent.updated',eventId,offer}
 assert.equal(s.CallConsentOffer.safeParse(offer).success,valid)
 assert.equal(s.ServerEventV2.safeParse(frame).success,valid)
 for(const obj of [{...frame, revision:1},{...frame,offer:undefined},{...frame,eventId:undefined},{...frame,offer:{...offer,revision:1}}])assert(!s.ServerEventV2.safeParse(obj).success)
}
for(const v1 of s.ServerEvent.options){
 const v2=s.ServerEventV2.options.find(o=>o.shape.type.value===v1.shape.type.value)
 assert.equal(v2.shape.v.value,2)
 if(v1.shape.type.value==='consent.updated')continue
 assert.deepEqual(Object.keys(v1.shape).sort(),Object.keys(v2.shape).sort())
 for(const k of Object.keys(v1.shape))if(k!=='v')assert.equal(v2.shape[k],v1.shape[k])
}
console.log('All runtime probes passed')
