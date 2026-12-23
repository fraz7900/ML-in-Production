export const Platform={OS:global.platform};
export const PermissionsAndroid={PERMISSIONS:{},request:async()=>{global.calls.push('permission');return 'granted'}};
export const mediaDevices={getUserMedia:async()=>{global.calls.push('gum');return {getTracks:()=>[]}}};
let active=false;
export const AudioSession={configureAudio:async()=>global.calls.push('config'),startAudioSession:async()=>{active=true;global.calls.push('start')},stopAudioSession:async()=>{active=false;global.calls.push('stop')},getAudioOutputs:async()=>active?['earpiece']:[],selectAudioOutput:async()=>global.calls.push('route')};