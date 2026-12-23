/** @jest-environment node */
import {loadSdk} from '../../projects/yaarian/apps/mobile/test-support/sdkRoomHarness';
import {createSdkMediaRoom} from '../../projects/yaarian/apps/mobile/src/calls/sdkMediaRoom';
import {createAudioQueue} from '../../projects/yaarian/apps/mobile/src/calls/audioQueue';
import {createLiveKitMedia} from '../../projects/yaarian/apps/mobile/src/calls/liveKitMedia';
import {START_MS} from '../../projects/yaarian/apps/mobile/test-support/callFakes';
import {FakeAudioBridge,joinRequest} from '../../projects/yaarian/apps/mobile/test-support/mediaFakes';
const sdk=loadSdk(), ev='localTrackUnpublished';
let n=0;
const flush=async()=>{for(let i=0;i<3;i++) await new Promise(r=>setImmediate(r))};
function setup(fail=false){
 const h=sdk.harness(), track=h.captureTrack('a'+ ++n), engine=h.room.engine as any;
 let fire=()=>{}, cancels=0;
 const room=createSdkMediaRoom(h.room,{schedule:(fn,ms)=>{
   if(fail) throw Error('internal');
   expect(ms).toBe(8000);fire=fn;return ()=>{cancels++};
 }});
 const pub=()=>[...h.room.localParticipant.trackPublications.values()][0];
 const remote=(b:boolean)=>engine.emit('remoteMute',pub().trackSid,b);
 return {h,room,engine,track,pub,remote,fire:()=>fire(),cancels:()=>cancels};
}
async function session(t:ReturnType<typeof setup>){
 const join=await createLiveKitMedia({sessionId:'S1',environment:'test',createRoom:()=>t.room,
 audio:createAudioQueue(new FakeAudioBridge([])), capture:{requestPermission:async()=>'granted',acquire:async()=>t.track},
 captureEnabled:true,guard:{isInstalled:()=>true,protect:()=>undefined},sdk:{setLogLevel:()=>undefined},now:()=>START_MS}).join(joinRequest());
 join.beginCapture();await flush();return join;
}
test.each(['mute','close','session-mute','session-close'])('actual SDK mutex held, %s',async what=>{
 const t=setup(), {room,track,h,remote,pub}=t;
 const join=what.startsWith('session')?await session(t):null;
 const p=join??await room.publishAudio(track);
 const local=pub().track as any;
 expect(local.mediaStreamTrack).toBe(track.raw);expect(local.isUserProvided).toBe(true);
 remote(true);await flush();expect(track.enabled).toBe(false);
 const unlock=await local.muteLock.lock(), mark=h.native.calls.length;
 remote(false);await flush();
 const closing=what.endsWith('close');
 const done=closing?(join?join.release():room.disconnect()):p.setMuted(true);
 await flush();unlock();await done;await flush();
 expect(h.native.calls.slice(mark)).not.toContain('enabled:'+track.id+':true');
 expect(track.enabled).toBe(false);
 if(!closing){
  expect(local.isMuted).toBe(true);
  await p.setMuted(false);await flush();
  expect(local.isMuted).toBe(false);expect(track.enabled).toBe(true);
  expect(local.mediaStreamTrack).toBe(track.raw);
  if(join)join.release();else await room.disconnect();
 }
 await flush(); expect(track.live).toBe(false);
 expect(h.native.calls.slice(mark)).toContain('release:'+track.id);
});
test('per-object gate, native stop sequence and independent next track',async()=>{
 const {room,track,h}=setup(), other=h.rawTrack('other');
 const p=await room.publishAudio(track);
 await p.setMuted(true);track.raw.enabled=true;expect(track.enabled).toBe(false);
 other.enabled=false;other.enabled=true;expect(other.enabled).toBe(true);
 await p.setMuted(false);
 const mark=h.native.calls.length;
 await room.disconnect();track.raw.enabled=true;
 expect(track.enabled).toBe(false);expect(track.live).toBe(false);
 expect(h.native.calls.slice(mark,mark+2)).toEqual(['enabled:'+track.id+':false','release:'+track.id]);
});
test('recover from failed mute, remote unmute blocked, then repeated quick taps',async()=>{
 const {room,track,h,pub,remote}=setup(), p=await room.publishAudio(track);
 const local=pub().track as any;
 jest.spyOn(local,'mute').mockRejectedValueOnce(Error('fake'));
 await expect(p.setMuted(true)).rejects.toThrow('fake');remote(false);await flush();
 expect(track.enabled).toBe(false);await p.setMuted(false);expect(track.enabled).toBe(true);
 const first=p.setMuted(true), second=p.setMuted(false);
 const mark=h.native.calls.length;
 await Promise.all([first,second,p.setMuted(true)]);await flush();
 expect(h.native.calls.slice(mark)).not.toContain('enabled:'+track.id+':true');
 expect([p.muted,local.isMuted,track.enabled]).toEqual([true,true,false]);
 await p.setMuted(false);expect(track.enabled).toBe(true);await room.disconnect();
});
function perms(s:string):string[]{return s?[...s].flatMap(c=>perms(s.replace(c,'')).map(v=>c+v)):['']}
test.each(['addTrack','negotiate'] as const)('orders while pending at %s',async step=>{
 for(const result of ['ok','reject'])for(const seq of perms('RTCA')){
  const {room,h,engine,track,fire,cancels}=setup(), gate=h.hold(step);
  const pending=room.publishAudio(track).then(()=>'kept',e=>e.message);
  await flush();expect(h.reached(step)).toBe(1);
  for(const c of seq){
   if(c==='A')result==='ok'?gate.resolve():gate.reject(Error('internal'));
   if(c==='R')engine.emit(ev,{trackSid:'TR_1'});
   if(c==='T')fire();
   if(c==='C')void room.disconnect();
   if(c!=='A')expect(track.live).toBe(false);
  }
  const answer=await pending;await flush();
  expect([seq,result,answer,cancels(),h.closed(),h.room.localParticipant.trackPublications.size]).toEqual(
   [seq,result,seq.indexOf('R')<seq.indexOf('T')?'publish_revoked':'publish_failed',1,true,0]);
 }
});
test.each(['gate','on','publish','timer'])('setup failure %s',async stage=>{
 const {room,h,track,engine}=setup(stage==='timer');
 const before=engine.listeners(ev);
 const fail=()=>{throw Error('internal')};
 if(stage==='gate') Object.defineProperty(track.raw,'enabled',{configurable:false,get:()=>false,set:()=>{}});
 if(stage==='on')engine.on=fail;
 if(stage==='publish')h.room.localParticipant.publishTrack=fail;
 await expect(room.publishAudio(track)).rejects.toThrow(/^publish_failed$/);
 await flush(); expect(track.live).toBe(false);expect(h.closed()).toBe(true);
 expect(engine.listeners(ev).filter((l:any)=>!before.includes(l))).toHaveLength(0);
 expect(h.room.localParticipant.trackPublications.size).toBe(0);
});
test('partial engine registration that throws, with real disconnect',async()=>{
 const {room,track,h,engine}=setup(), before=engine.listeners(ev), orig=engine.on;
 engine.on=function(name,...args){orig.call(this,name,...args);throw Error('partial')};
 await expect(room.publishAudio(track)).rejects.toThrow(/^publish_failed$/);
 await flush();
 expect(track.live).toBe(false);expect(h.closed()).toBe(true);
 expect(engine.listeners(ev).filter((l:any)=>!before.includes(l))).toHaveLength(0);
});
test.each(['ok','reject'])('close without server signal followed by %s',async mode=>{
 const {room,h,track,fire}=setup(), gate=h.hold('negotiate');
 const pending=room.publishAudio(track).then(()=>'kept',e=>e.message);
 await flush();await room.disconnect();await flush();
 if(mode==='ok')gate.resolve();else gate.reject(Error('sdk'));
 expect(await pending).toBe(mode==='ok'?'publish_revoked':'publish_failed');
 fire();await flush();expect(h.room.localParticipant.trackPublications.size).toBe(0);
});
test('settled SDK rejection precedes late timeout or revoke',async()=>{
 const {room,h,track,fire,engine}=setup(),gate=h.hold('negotiate');
 const pending=room.publishAudio(track).then(()=>'kept',e=>e.message);
 await flush();gate.reject(Error('sdk'));await flush();
 engine.emit(ev,{trackSid:'TR_1'});fire();expect(await pending).toBe('publish_failed');
});
import {createSdkMediaRoom as base} from './base/sdkMediaRoom';
test.each([['base',base],['head',createSdkMediaRoom]] as const)('%s unmute after server unpublish',async (label,create)=>{
 const h=sdk.harness(),room=create(h.room),track=h.captureTrack(label);
 const p=await room.publishAudio(track);
 (h.room.engine as any).emit(ev,{trackSid:'TR_1'});await flush();
 expect(track.live).toBe(false);expect(track.enabled).toBe(false);
 const mark=h.native.calls.length;
 await p.setMuted(false);
 const observed=[track.live,track.enabled,p.muted,h.native.calls.slice(mark)];
 await room.disconnect();
 expect(observed).toEqual([false,false,true,[]]);
});
test.each([['base',base],['head',createSdkMediaRoom]] as const)('%s session state after removed publication',async (label,create)=>{
 const t=setup();t.room=create(t.h.room);
 const join=await session(t);expect(join.state().publication?.trackLive).toBe(true);
 t.engine.emit(ev,{trackSid:t.pub().trackSid});await flush();
 expect(join.state().publication?.trackEnabled).toBe(false);
 const mark=t.h.native.calls.length;
 await join.setMuted(false);await flush();
 const state=join.state();expect(t.h.native.calls.slice(mark)).toEqual([]);
 join.release();await flush();
 expect(state.publication).toMatchObject({trackEnabled:false,trackLive:false,publicationMuted:true});
});
