const mockCalls=[];
jest.mock("@livekit/react-native",()=>({AudioSession:{
  configureAudio:async()=>mockCalls.push('configure'),startAudioSession:async()=>mockCalls.push('start'),
  getAudioOutputs:async()=>['earpiece']
}}));
jest.mock("@livekit/react-native-webrtc",()=>({mediaDevices:{getUserMedia:async()=>{
 mockCalls.push('gum'); return {getTracks:()=>[{kind:'audio',readyState:'live'}]};
}}}));
import {getAndroidAudioQueue} from '../../projects/yaarian/apps/mobile/src/calls/androidAudioBridge';
import {createAndroidCapture} from '../../projects/yaarian/apps/mobile/src/calls/androidCapture';
import {createAndroidDevNative} from '../../projects/yaarian/apps/mobile/src/calls/nativeBridges';
import {Platform} from 'react-native';
test('F-T-039-462 release direct production bindings must not reach SDK', async()=>{
 const orig=global.__DEV__;global.__DEV__=false;
 try{
 const n=createAndroidDevNative({} as any,{platform:'android',environment:'development'});
 expect(await n.capture.acquire({leaseId:1,signal:new AbortController().signal})).toBeNull();
 expect(mockCalls).toEqual([]);
 const q=getAndroidAudioQueue();
 const l=q.open({sessionId:'s',callId:'c',gen:1});
 await q.start(l);
 await createAndroidCapture().acquire({leaseId:l.id,signal:new AbortController().signal});
 expect(mockCalls).toEqual([]);
 } finally {global.__DEV__=orig}
});
test('F-T-039-462 supplied labels can disagree with actual platform and configured deployment',async()=>{
 const orig=process.env.EXPO_PUBLIC_APP_ENV;
 try {
 expect(Platform.OS).toBe('ios');
 process.env.EXPO_PUBLIC_APP_ENV='production';
 const n=createAndroidDevNative({} as any,{platform:'android',environment:'development'});
 expect(await n.capture.acquire({leaseId:1,signal:new AbortController().signal})).toBeNull();
 }finally{process.env.EXPO_PUBLIC_APP_ENV=orig}
});
