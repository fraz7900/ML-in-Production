// Node 24, from repository root. Set T015_DEPS to a lockfile npm ci --ignore-scripts
// workspace (with node_modules). No network, real credentials, devices or DB.
// Checks reproduce counterexamples to design assumptions, not a Phase 2 implementation.
const assert = require('node:assert/strict');
const {readFileSync: read} = require('node:fs');
const {resolve} = require('node:path');
const workspace = 'projects/yaarian/';
const modules = resolve(process.env.T015_DEPS || workspace, 'node_modules') + '/';
const deps = require('node:module').createRequire(modules + 'probe.cjs');
const ts = deps('typescript');
function load(path, mocks) {
  const js = ts.transpileModule(read(path, 'utf8'), {compilerOptions:{
    module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, esModuleInterop:true
  }}).outputText;
  const out = {};
  new Function('exports','require',js)(out,k=>mocks[k] ?? deps(k));
  return out;
}
async function server(){
  const shared = workspace+'packages/shared/src/';
  const common = load(shared+'common.ts',{});
  const contracts = load(shared+'calls.ts',{'./common.js':common});
  const base = workspace+'services/backend/src/';
  const caller='acct_'+'a'.repeat(22), callee='acct_'+'b'.repeat(22), id='call_'+'c'.repeat(22);
  const now = new Date(10000);
  const row = {id, caller, callee, friendship_id:'fshp_'+'d'.repeat(22), created_at:new Date(0),
    ring_expires_at:new Date(60000), accepted_at:now, state:'accepted', room_ready_at:now, room_provisioned_once:true};
  const accounts = new Map([caller,callee].map(k=>[k,{status:'active', declared_adult:true, handle:'synthetic'}]));
  const actions = {};
  const app={post:(k,f)=>actions[k]=f,get:(k,f)=>actions[k]=f};
  const services={media:{probe:async()=>({})},config:{CALL_MAX_DURATION_MINUTES:60,LIVEKIT_TOKEN_TTL_SECONDS:30,LIVEKIT_URL:'wss://'+['synthetic','invalid'].join('.')},rate:{check:async()=>{}}};
  class HttpError extends Error {constructor(status){super();this.status=status}}
  const mocks={
    '@yaarian/shared':{...common,...contracts},
    '../auth/routes.js':{viewer:async(_,r)=>r.viewer},
    '../consent/routes.js':{warmUp:async()=>true,consents:async()=>new Set(accounts.keys())},
    '../db.js':{one:async(_,q)=>q.includes('INSERT INTO call_participants')?{identity:'cp_'+'e'.repeat(22)}:q.includes('FROM friendships')?
      {removed_at:null,account_a:caller,account_b:callee}:row,
      dbNow:async()=>now,lockAccounts:async()=>accounts,blocked:async()=>false},
    '../delivery.js':{change:(_,fn)=>fn({query:async q=>{
      if(q.includes('latest_token_exp_at'))return;assert.match(q,/UPDATE calls SET state = 'ended'/);row.state='ended';
    }},()=>{})},
    '../friends.js':{otherFriend:()=>callee},
    '../http.js':{HttpError,param:()=>id,parse:(schema,v)=>schema.parse(v),requireSame:assert.equal},
    '../rooms/media.js':{confirmRoomCleanup:async()=>{},queueRoomCleanup:async()=>false},
    './media.js':{pendingProvisioning:async()=>null}, 'livekit-server-sdk':{
      TrackSource:{MICROPHONE:1},AccessToken:class {
        addGrant(){}
        async toJwt(){return 'a.'+Buffer.from(JSON.stringify({exp:this.ttl})).toString('base64url')+'.b'}
      }
    }
  };
  const calls=load(base+'calls/routes.ts',mocks);
  calls.registerCalls(app,services);
  load(base+'rooms/routes.ts',{...mocks,'../calls/routes.js':calls}).registerRooms(app,services);
  const act = action=>actions['/v1/calls/:callId/actions']({viewer:callee,body:{action,callId:id}});
  // A has already committed. B arrives under the same account lock and sees A's accepted row.
  const winner=calls.callView(row), loser=await act('accept');
  assert.deepEqual(winner,loser);
  console.log('101 losing session gets identical accepted reply');
  await act('end');
  assert.equal(row.state,'ended');
  console.log('102 late compensation from loser ended winner');
  Object.assign(row,{state:'accepted',room_ready_at:null,room_provisioned_once:false});
  const view=await actions['/v1/calls/:callId']({viewer:caller});
  assert.equal(view.state,'accepted');
  await assert.rejects(actions['/v1/calls/:callId/token']({viewer:caller}),{status:503});
  Object.assign(row,{room_ready_at:now,room_provisioned_once:true});
  const status=await actions['/v1/calls/:callId/token']({viewer:caller},{
    header(){return this},send(v){return v.token?200:0}
  });
  assert.equal(status,200);
  console.log('103 accepted GET then token 503 pending and 200 ready (fake signer)');
}
async function acquisition(){
  const prompt=Promise.withResolvers();
  let retired=false, nativeAfterRetirement=false;
  const gum=load(modules+'@livekit/react-native-webrtc/src/getUserMedia.ts',{
    'react-native':{NativeModules:{LKRNWebRTCModule:{getUserMedia(_,ok){
      nativeAfterRetirement=retired;ok('synthetic',[]);
    }}}},
    './Permissions':{request:()=>prompt.promise},'./RTCUtil':{normalizeConstraints:c=>c},
    './MediaStream':class {},'./MediaStreamError':class {}
  }).default;
  const pending=gum({audio:true,video:false});
  retired=true;prompt.resolve(true);await pending;
  assert(nativeAfterRetirement);
  console.log('104 native acquisition invoked after retirement on permission grant (mock bridge, no hardware claim)');
}
function routing(){
  // Minimal model of AudioSwitchManager.java:127-158 with a paused Handler.
  let active='A', front;
  const stop=()=>{front=()=>{active=null}};
  const start=()=>{if(active===null)front=()=>{active='B'}};
  stop();start();front();
  assert.equal(active,null);
  console.log('105 Android schedule model: start B skipped before queued stop A runs');
}
async function signaling(){
  global.RTCPeerConnection=class {
    createDataChannel(){return {close(){}}}
    close(){} getSenders(){return []}
    async createOffer(){return {type:'offer',sdp:'v=0\r\n'}}
    async setLocalDescription(d){this.localDescription=d}
    addTrack(){} addTransceiver(){}
  };
  global.LiveKitReactNativeGlobal={platform:'android'};
  global.WebSocket=class extends EventTarget {
    constructor(){super();queueMicrotask(()=>{const e=new Event('error');this.onerror?.(e);this.dispatchEvent(e)})}
    close(){}
  };
  let observed=false;
  global.fetch=async input=>{
    const u=new URL(input);
    observed ||= u.protocol==='https:' && u.pathname.endsWith('/validate') && u.searchParams.get('access_token')==='dummy';
    return new Response('',{status:401});
  };
  const lk=deps('livekit-client');lk.setLogLevel('silent');
  const room=new lk.Room();
  const origin='wss://'+['synthetic','invalid'].join('.');
  await assert.rejects(room.connect(origin,'dummy',{maxRetries:0,websocketTimeout:500}));
  assert(observed);
  console.log('106 failed upgrade caused HTTPS validation fetch with dummy access_token');
}
(async()=>{await server();await acquisition();routing();await signaling();process.exit(0)})()
.catch(e=>{console.error(e.name,e.stack.split('\n').filter(l=>l.includes('probes.cjs')).map(l=>l.match(/cjs:\d+/)?.[0])); process.exit(1)});
