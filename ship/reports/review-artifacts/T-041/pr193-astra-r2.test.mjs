// From repository root, after npm run build:shared in projects/yaarian:
// node --test --test-isolation=none data/pr193-astra-r2.test.mjs
// Contract counterexamples only. No route, database or session is simulated beyond the named inputs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
const s=await import(resolve('projects/yaarian/packages/shared/dist/index.js'));
const pair={kindEnabled:true,blockedEitherWay:false,eitherSuspended:false,eitherRestricted:false,
 callerDeclaredAdult:true,calleeDeclaredAdult:true,bothEmailConfirmed:true};
const send={...pair,languageShared:true,withinLimits:true,eitherInLiveCall:false};
const accept={...pair,actorIsRecipient:true,requestPending:true,requestExpired:false,
 requestBindingValid:true,languageShared:true,withinLimits:true,eitherInLiveCall:false};
const running={...pair,requesterIsParticipant:true,requestBindingValid:true,callAccepted:true,pastDeadline:false};
const token={...running,sessionAllowed:true};
const join={...running,identityBound:true,roomCurrent:true};
const decide=(stage,facts)=>s.callEligibility({kind:"practice",stage,facts});
const a=s.newOpaqueId('acct'), b=s.newOpaqueId('acct');
const old=s.TalkRequest.parse({id:s.newOpaqueId('treq'),kind:'practice',requester:a,recipient:b,language:'ur',
 promptId:'practice_short',status:'closed',createdAt:'2026-12-01T10:00:00Z',expiresAt:'2026-12-01T10:01:00Z'});
const current=s.TalkRequest.parse({...old,id:s.newOpaqueId('treq'),status:'pending',language:'en',
 createdAt:'2026-12-01T10:02:00Z',expiresAt:'2026-12-01T10:03:00Z'});
function first(pathId,body,stored,actor,call){
 const action=s.TalkRequestAction.parse(body);
 assert.equal(pathId,stored.id);
 assert.equal(action.action,'accept');
 // Deliberately exercise the binding even without the separate path/body check.
 const facts={...accept,actorIsRecipient:actor===stored.recipient,requestPending:stored.status==='pending',
 requestExpired:Date.parse(stored.expiresAt)<=Date.parse('2026-12-01T10:02:10Z'),
 requestBindingValid:s.talkRequestBindsCall(stored,{...call,requestId:action.requestId})};
 return decide('accept',facts);
}
test('F-T-041-21: accepting old id must not authorize a different pending request on the same pair',()=>{
 const call={kind:'practice',caller:a,callee:b,requestId:current.id};
 const attempt=requestId=>first(current.id,{action:'accept',requestId},current,b,call).eligible;
 assert.equal(attempt(current.id),true);
 assert.notEqual(old.id,current.id);
 assert.equal(attempt(old.id),false,'old body / new path passed the documented facts');
});
// Section 3: project a complete policy snapshot onto only the inputs the shared schema takes.
// A throw for an extra key is NOT a policy decision. No request is charged twice.
function project(stage,schema,snapshot){
 const facts=Object.fromEntries(Object.keys(schema.shape).map(k=>[k,snapshot[k]]));
 return decide(stage,facts).eligible;
}
for(const [stage,schema,good] of [['request',s.PracticeRequestFacts,send],['accept',s.PracticeAcceptFacts,accept]]){
 test('F-T-041-22: '+stage+' can distinguish a pair exclusion independently of a block or staff restriction',()=>{
  const attempt=pairExcluded=>project(stage,schema,{...good,withinLimits:true,pairExcluded,fixedPromptValid:true,actorIsCaller:true});
  assert.deepEqual([attempt(false),attempt(true)],[true,false]);
 });
}
test('F-T-041-23: first accept can recheck an exceeded limit, without incrementing the count',()=>{
 const attempt=withinLimits=>project('accept',s.PracticeAcceptFacts,{...accept,withinLimits,pairExcluded:false,fixedPromptValid:true});
 assert.deepEqual([attempt(true),attempt(false)],[true,false]);
});
test('every boolean vector of the declared practice policy, with only one positive per stage',()=>{
 for(const [stage,good] of Object.entries({request:send,accept,token,join})){
  const keys=Object.keys(good);
  for(let bits=0;bits<2**keys.length;bits++){
   const v=Object.fromEntries(keys.map((k,i)=>[k,Boolean(bits & (1<<i))]));
   assert.equal(decide(stage,v).eligible,keys.every(k=>v[k]===good[k]),stage+' '+bits);
  }
 }
});
test('dispatch does not read facts for unknown kind, unknown stage or open',()=>{
 for(const [kind,stage,reason] of [['other','other','unknown_kind'],['practice','other','unknown_stage'],['open','token','not_supported']]){
  assert.deepEqual(s.callEligibility({kind,stage,get facts(){throw Error('read');}}),{eligible:false,reason});
 }
});
test('wrong session/identity wins over pair state',()=>{
 for(const [stage,facts] of [['token',{...token,sessionAllowed:false}],['join',{...join,identityBound:false}]]){
  assert.deepEqual(decide(stage,{...facts,blockedEitherWay:true}),{eligible:false,reason:stage==='token'?'other_session':'identity_invalid'});
 }
});
test('inherited facts with no own fields pass (non-JSON inputs only)',()=>{
 const inherited=Object.create(accept);
 assert.equal(Object.keys(inherited).length,0);
 assert.equal(decide('accept',inherited).eligible,true);
});

for(const [stage,good] of [['request',send],['accept',accept]]){
 test('F-T-041-22 documented sources at '+stage,()=>{
  for(const patch of [{blockedEitherWay:true},{eitherRestricted:true},{withinLimits:false}])
   assert.equal(decide(stage,{...good,...patch}).eligible,false);
  assert.throws(()=>decide(stage,{...good,pairExcluded:false}));
 });
}
test('F-T-041-21/24: equality of four fields versus full live binding',()=>{
 const call={kind:'practice',caller:a,callee:b,requestId:current.id,id:s.newOpaqueId('call')};
 const linked=s.TalkRequest.parse({...current,status:'accepted',callId:call.id});
 for(const row of [linked,current,{...linked,callId:s.newOpaqueId('call')}]){
  assert.equal(s.talkRequestBindsCall(row,call),true);
  const requestBindingValid=row.status==='accepted' && row.callId===call.id && s.talkRequestBindsCall(row,call);
  for(const [stage,good] of [['token',token],['join',join]]){
   assert.equal(decide(stage,{...good,requestBindingValid}).eligible,row===linked);
  }
 }
});
test('F-T-041-28 credential precedence under all running-call combinations',()=>{
 for(const [stage,good,field,reason] of [['token',token,'sessionAllowed','other_session'],['join',join,'identityBound','identity_invalid']]){
  const keys=Object.keys(good).filter(k=>k!==field);
  for(let bits=0;bits<2**keys.length;bits++){
   const facts={...Object.fromEntries(keys.map((k,i)=>[k,Boolean(bits&(1<<i))])),[field]:false};
   assert.deepEqual(decide(stage,facts),{eligible:false,reason:facts.requesterIsParticipant?reason:'not_participant'});
  }
 }
});
