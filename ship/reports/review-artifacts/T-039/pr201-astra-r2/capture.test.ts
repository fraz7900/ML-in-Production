import { NativeModules } from 'react-native';
import {createAndroidCapture} from '../../projects/yaarian/apps/mobile/src/calls/androidCapture';
import {createSdkMediaRoom} from '../../projects/yaarian/apps/mobile/src/calls/sdkMediaRoom';
const mod=NativeModules.LKRNWebRTCModule={
 addListener:jest.fn(),removeListeners:jest.fn(),mediaStreamRelease:jest.fn(),
 mediaStreamTrackRelease:jest.fn(),mediaStreamRemoveTrack:jest.fn(),mediaStreamTrackSetEnabled:jest.fn()
};
const Stream=require('@livekit/react-native-webrtc/lib/commonjs/MediaStream').default;
let n=0;
function make(state='live'){
 const id='s'+(++n);
 return new Stream({streamId:id,streamReactTag:id,tracks:[{kind:'audio',readyState:state,enabled:true,remote:false,id:'t'+n}]});
}
function get(stream,signal=new AbortController().signal){
 return createAndroidCapture({getUserMedia:async()=>stream,requestMicrophonePermission:async()=>'granted'}).acquire({leaseId:n,signal});
}
beforeEach(()=>jest.clearAllMocks());
test('F-T-039-463 acquire must return live or null',async()=>{
 expect(await get(make('ended'))).toBeNull();
});
test.each([false,true])('F-T-039-464 acquired stream is released, abort=%s',async(abort)=>{
 const stream=make(), raw=stream.getTracks()[0];
 const c=new AbortController();
 const p=get(stream,c.signal); if(abort)c.abort();
 const t=await p;
 if(abort)expect(t).toBeNull();else t.stop();
 expect(raw.readyState).toBe('ended');
 expect(mod.mediaStreamTrackRelease).toHaveBeenCalledWith(raw.id);
 expect(mod.mediaStreamRelease).toHaveBeenCalledWith(stream.id);
});
test('two independent SDK tracks publish with prototype enabled accessors and stop once',async()=>{
 const seen=new Set();
 for(let i=0;i<2;i++){
 const stream=make(), raw=stream.getTracks()[0];
 const t=await get(stream);
 const on=jest.fn(),off=jest.fn(),local={on,off,mute:async()=>{},unmute:async()=>{}};
 const publishTrack=jest.fn(async()=>({track:local}));
 const room=createSdkMediaRoom({on,off,state:'connected',engine:{on,off},disconnect:jest.fn(),
 localParticipant:{publishTrack,trackPublications:new Map([['track',{track:local}]])}} as any);
 const p=await room.publishAudio(t);
 expect(p.track).toBe(t);expect(publishTrack).toHaveBeenCalledWith(raw,{source:'microphone'});
 expect(t.mediaStreamTrack).toBe(raw);seen.add(raw);
 t.setEnabled(false);expect(raw.enabled).toBe(false);t.setEnabled(true);expect(raw.enabled).toBe(true);
 const cb=jest.fn();t.onChange(cb);room.disconnect(); t.stop();expect(cb).toHaveBeenCalledTimes(1);
 expect(raw.readyState).toBe('ended');expect(raw.enabled).toBe(false);
 }
 expect(seen.size).toBe(2);
});
test('F-T-039-466 a throwing observer must not lose the second stop notification',async()=>{
 const t=await get(make());const cb=jest.fn();
 t.onChange(()=>{throw Error('observer');}); t.onChange(cb);
 try{ t.stop(); }catch{}
 t.stop();expect(t.live).toBe(false);
 expect(cb).toHaveBeenCalledTimes(1);
});

test.each([true,false])('stream and track teardown order on abort=%s',async abort=>{
 const stream=make(),raw=stream.getTracks()[0], ctl=new AbortController();
 const p=get(stream,ctl.signal);if(abort)ctl.abort();
 const t=await p;
 if(t){
  expect(t.live).toBe(true);expect(mod.mediaStreamTrackRelease).not.toHaveBeenCalled();
  const seen=[];t.onChange(()=>{throw Error('first')});t.onChange(()=>seen.push(t.live));
  t.stop();t.stop();expect(seen).toEqual([false]);
 }
 expect(raw.enabled).toBe(false);expect(raw.readyState).toBe('ended');
 for(const fn of [mod.mediaStreamRemoveTrack,mod.mediaStreamRelease,mod.mediaStreamTrackRelease])expect(fn).toHaveBeenCalledTimes(1);
 expect(mod.mediaStreamRemoveTrack.mock.invocationCallOrder[0]).toBeLessThan(mod.mediaStreamTrackRelease.mock.invocationCallOrder[0]);
});
test('ended callback twice through reentrant stop?',async()=>{
 const stream=make(),raw=stream.getTracks()[0], t=await get(stream);
 const seen=[];t.onChange(()=>{seen.push(t.live);t.stop()});
 raw.stop();raw.dispatchEvent(new (require('@livekit/react-native-webrtc/lib/commonjs/vendor/event-target-shim').Event)('ended'));t.stop();
 expect(seen).toEqual([false]);
});
