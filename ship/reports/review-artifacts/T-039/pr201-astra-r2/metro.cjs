const path = require('node:path'), vm=require('node:vm'),fs=require('node:fs'), assert=require('node:assert/strict');
process.env.TMPDIR=__dirname;
const app=path.resolve('projects/yaarian/apps/mobile');
process.chdir(app);
const Metro=require('metro'),{getDefaultConfig}=require('expo/metro-config');
const entry=path.join(__dirname,'entry.ts'),stub=path.join(__dirname,'stub.ts');
fs.writeFileSync(entry,`import * as native from '../../projects/yaarian/apps/mobile/src/calls/nativeBridges';
import * as audio from '../../projects/yaarian/apps/mobile/src/calls/androidAudioBridge';
import * as cap from '../../projects/yaarian/apps/mobile/src/calls/androidCapture';
global.api={native,audio,cap};`);
fs.writeFileSync(stub,`export const Platform={OS:global.platform};
export const PermissionsAndroid={PERMISSIONS:{},request:async()=>{global.calls.push('permission');return 'granted'}};
export const mediaDevices={getUserMedia:async()=>{global.calls.push('gum');return {getTracks:()=>[]}}};
let active=false;
export const AudioSession={configureAudio:async()=>global.calls.push('config'),startAudioSession:async()=>{active=true;global.calls.push('start')},stopAudioSession:async()=>{active=false;global.calls.push('stop')},getAudioOutputs:async()=>active?['earpiece']:[],selectAudioOutput:async()=>global.calls.push('route')};`);
const base=getDefaultConfig(app);
const config={...base,watchFolders:[...base.watchFolders,__dirname],maxWorkers:1,resetCache:true,cacheStores:[],reporter:{update(){}},resolver:{...base.resolver,resolveRequest:(c,n,p)=>['react-native','@livekit/react-native','@livekit/react-native-webrtc'].includes(n)?{type:'sourceFile',filePath:stub}:c.resolveRequest(c,n,p)}};
const req={leaseId:1,signal:new AbortController().signal};
async function exercise(n){
 await n.capture.requestPermission();await n.capture.acquire(req);
 const l=n.audio.open({sessionId:'a',callId:'c',gen:1});
 await n.audio.start(l);await n.audio.setRoute(l,'speaker');await n.audio.stop(l);
}
async function run(dev,env){
 if(env===undefined)delete process.env.EXPO_PUBLIC_APP_ENV;else process.env.EXPO_PUBLIC_APP_ENV=env;
 const {code}=await Metro.runBuild(config,{entry,dev,minify:false,platform:'android'});
 for(const platform of ['android','ios']){
 const c={platform,URL,console,calls:[],setTimeout,clearTimeout,performance};c.global=c;
 vm.runInNewContext(code,c);
 const {native,audio,cap}=c.api;
 assert.deepEqual(Object.keys(native).sort(),['createAndroidDevNative','createUnavailableNative']);
 assert.deepEqual(Object.keys(cap),['createAndroidCapture']);
 assert.deepEqual(Object.keys(audio).sort(),['AUDIO_CONFIRM_TIMEOUT_MS','AUDIO_FINAL_READ_TIMEOUT_MS','AUDIO_POLL_INTERVAL_MS','EARPIECE_FIRST_OUTPUTS','createAndroidAudioBridge']);
 assert.throws(()=>audio.createAndroidAudioBridge());
 const a=audio.createAndroidAudioBridge({});
 await a.start({earpieceFirst:true});await a.stop();await a.setRoute('speaker');
 const b=cap.createAndroidCapture();await b.requestPermission();await b.acquire(req);
 await exercise(native.createUnavailableNative({}));assert.equal(c.calls.length,0);
 const make=()=>native.createAndroidDevNative({},{environment:'development',platform:'android'});
 const original=make();await exercise(original);
 const allowed=dev&&platform==='android'&&['development','test'].includes(env);
 console.log(dev,env,platform,'before',c.calls.join(',')||'-');
 assert.equal(c.calls.length,allowed?6:0);
 c.calls.length=0;
 const changed=Reflect.set(c.process.env,'EXPO_PUBLIC_APP_ENV',allowed?'production':'development');
 await exercise(original);const retained=c.calls.length;c.calls.length=0;await exercise(make());
 console.log('write',changed,'retained',retained,'new',c.calls.join(',')||'-');
 }
}
(async()=>{for(const e of ['development','test','production','staging','unknown','',undefined])await run(true,e);await run(false,'development')})().catch(e=>{console.error(e.stack.slice(-1300));process.exitCode=1});
