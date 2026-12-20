// Run from worktree root with node after npm run build:shared.
// Optional argv[2] points to the compiled shared dist/index.js on 341bcc9.
import assert from "node:assert/strict";
import {resolve} from "node:path";
const api=await import(resolve('projects/yaarian/packages/shared/dist/index.js'));
const {Call,CallView,CallState,CallAction,CallRequest,RingingCall,VoipPushPayload,ServerEvent,ServerEventV2}=api;
const key="acceptedByThisSession";
const id=(p,c)=>p+"_"+c.repeat(22);
const caller=id("acct","a"),callee=id("acct","b"),friendshipId=id("fshp","f"),callId=id("call","c");
const createdAt="2026-12-17T00:00:00Z",ringExpiresAt="2026-12-17T00:00:30Z";
const call={id:callId,friendshipId,caller,callee,createdAt,ringExpiresAt,state:"ringing"};
const markerValues=[true,false,null,0,1,[],{},'false','yr1_'+'t'.repeat(43),'a'.repeat(64)];
function rejects(schema,value) {
  assert(schema.safeParse(value).success);
  for(const m of markerValues) assert(!schema.safeParse({...value,[key]:m}).success);
}
const summary=(s,x)=>{const r=s.safeParse(x);return r.success?r.data:r.error.issues};
let count=0;
const base=process.argv[2] && await import(resolve(process.argv[2]));
if(base) assert.deepEqual(Object.keys(api).filter(k=>!Object.hasOwn(base,k)).sort(),["CALL_VIEW_HEADER","CALL_VIEW_HEADER_VALUE","CallView"]);
if(base) for(const k of Object.keys(base)) assert.equal(typeof api[k],typeof base[k]);
for(const state of [...CallState.options,"other","",null,1]){
 const c={...call,state};
 if(Call.safeParse(c).success) rejects(Call,c);
 for(const k of [...Object.keys(c),'sessionId','constructor','__proto__','unexpected',key]) {
   for(const m of [...markerValues,caller,createdAt,"2026-12-17T00:02:00.000Z","2026-12-17T00:02:00.001Z",undefined]){
     const x={...c,[k]:m};
     if(base) for(const name of ['Call','RingingCall']) {
       assert.deepEqual(summary(api[name],x),summary(base[name],x)); count++;
     }
     if(m===undefined) delete x[k];
     const plain={...x}; delete plain[key];
     assert.equal(CallView.safeParse(x).success,Call.safeParse(plain).success &&
       (!(key in x)||(typeof x[key]==="boolean" && x.state==="accepted")));
   }
 }
}
console.log(count,"base vs HEAD Call/RingingCall comparisons with complete issues. JSON matrix passed.");
for(const state of CallState.options){
 const output=CallView.parse({...call,state,[key]:undefined});
 console.log(state,"own undefined key",Object.hasOwn(output,key),"serialized key",Object.hasOwn(JSON.parse(JSON.stringify(output)),key));
}
rejects(RingingCall,call);
rejects(CallRequest,{friendshipId});
for(const action of CallAction.shape.action.options) rejects(CallAction,{action,callId});
rejects(VoipPushPayload,{kind:"call.ringing",callId,friendshipId,callerHandle:"chai_lover",ringExpiresAt});
for(const s of api.StandardPushPayload.options) rejects(api.StandardPushPayload,{kind:s.shape.kind.value,...(s.shape.friendshipId?{friendshipId}:{})});
const request={id:id("freq","r"),from:caller,to:callee,introPromptId:"shared_interest",introInterest:"cricket",status:"pending",createdAt,expiresAt:ringExpiresAt};
const state={friendshipId,mine:true,mutual:true,warmedUp:true};
for(const [v,schema] of [[1,ServerEvent],[2,ServerEventV2]]){
 const rows={
 "friend.request.received":{request},"friend.request.updated":{request:{...request,status:"accepted"}},
 "chat.message":{message:{id:id("msg","m"),friendshipId,from:caller,text:"hello",sentAt:createdAt}},
 "consent.updated":v===1?{state}:{offer:{...state,receipt:"cr1_"+"a".repeat(341)+"A"}},
 "call_settings.updated":{settings:{receiveCalls:true,quietHours:null,revision:3}},
 "call.ringing":{call},"call.accepted":{callId},"call.declined":{callId},"call.expired":{callId},
 "call.cancelled":{callId},"call.ended":{callId,reason:"hangup"},"block.applied":{accountId:callee},error:{code:"internal"}};
 assert.deepEqual(Object.keys(rows).sort(),schema.options.map(o=>o.shape.type.value).sort());
 for(const [type,fields] of Object.entries(rows)){
   const event={v,type,eventId:id("evt","e"),...fields};
   rejects(schema,event);
   for(const [k,x] of Object.entries(fields)) if(typeof x==="object")
     for(const m of markerValues) assert(!schema.safeParse({...event,[k]:{...x,[key]:m}}).success);
 }
 console.log("v"+v,Object.keys(rows).length,"event envelopes and nested objects rejected markers");
}
