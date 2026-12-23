import {NativeModules,DeviceEventEmitter} from 'react-native';
test('F-T-039-467 a remote removal should not print its track id',()=>{
 NativeModules.LKRNWebRTCModule={peerConnectionInit:()=>true,addListener:jest.fn(),removeListeners:jest.fn()};
 const spy=jest.spyOn(console,'log').mockImplementation(()=>{});
 try{
 const {RTCPeerConnection,MediaStreamTrack}=require('@livekit/react-native-webrtc');
 require("livekit-client").setLogLevel("silent");
 const pc=new RTCPeerConnection({});
 const track=new MediaStreamTrack({remote:true,kind:'audio',enabled:true,id:'synthetic-remote-id',readyState:'live'});
 pc.getReceivers=()=>[{id:'rx',track}];
 const stream={_tracks:[track],dispatchEvent:jest.fn()};
 pc._remoteStreams.set('s',stream);
 DeviceEventEmitter.emit('peerConnectionOnRemoveTrack',{pcId:pc._pcId,receiverId:'rx'});
 expect(stream._tracks).toHaveLength(0);
 expect(JSON.stringify(spy.mock.calls)).not.toContain(track.id);
 }finally{spy.mockRestore()}
});
