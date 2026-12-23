/** @jest-environment node */
// From projects/yaarian/apps/mobile, run ../../node_modules/.bin/jest --runInBand --roots "$PWD/../../../../data/run2" --runTestsByPath "$PWD/../../../../data/run2/delta.test.ts"
import {createSdkMediaRoom} from "../src/calls/sdkMediaRoom";
import {loadSdk} from "../test-support/sdkRoomHarness";
const sdk = loadSdk();
const settle = async () => {for(let i=0;i<6;i++) await new Promise(r=>setImmediate(r))};
const event = "localTrackUnpublished";
function setup(id:string){
  const h = sdk.harness();
  const engine = h.room.engine as unknown as {
    emit(name: string, ...args: unknown[]): boolean;
    listeners(name: string): unknown[];
    listenerCount(name: string): number;
    on: (...args: unknown[]) => unknown;
    addTrack: (...args: unknown[]) => unknown;
  };
  const track=h.captureTrack(id);
  let timer: undefined | (()=>void);
  const room=createSdkMediaRoom(h.room,{schedule:(fn,ms)=>{expect(ms).toBe(8000);timer=fn;return ()=>{timer=undefined}}});
  return {h,track,engine,room,fire:()=>timer?.(),active:()=>!!timer};
}
test.each(["mute","close"])("101 in-flight server unmute overtaken by %s", async action=>{
  const {h,track,engine,room}=setup(action);
  const p=await room.publishAudio(track);
  const [pub]=h.room.localParticipant.trackPublications.values();
  engine.emit("remoteMute",pub.trackSid,true);
  await settle();
  expect(track.raw.enabled).toBe(false);
  const start=h.native.calls.length;
  engine.emit("remoteMute",pub.trackSid,false);
  expect(track.raw.enabled).toBe(false);
  const changes:boolean[]=[];
  pub.track.on("unmuted",()=>changes.push(track.raw.enabled));
  if(action==="mute") await p.setMuted(true);
  else await room.disconnect();
  await settle();
  const observed={effects:h.native.calls.slice(start),enabled:track.raw.enabled,live:track.live,changes};
  console.log(action,observed);
  await room.disconnect();
  expect(observed.effects).not.toContain("enabled:"+action+":true");
  expect(changes).not.toContain(true);
  expect(observed.enabled).toBe(false);
});
test("101 closed before entry, and normal remote and local unmute",async()=>{
 const {h,track,engine,room}=setup("normal");
 const p=await room.publishAudio(track);
 const [pub]=h.room.localParticipant.trackPublications.values();
 engine.emit("remoteMute",pub.trackSid,true); await settle();
 expect(track.enabled).toBe(false);
 engine.emit("remoteMute",pub.trackSid,false); await settle();
 expect(track.enabled).toBe(true);
 await p.setMuted(true);await p.setMuted(false);expect(track.enabled).toBe(true);
 engine.emit("remoteMute",pub.trackSid,true); await settle();
 h.room.disconnect=async()=>{throw Error("native")};
 await Promise.resolve(room.disconnect()).catch(()=>{});
 await pub.unmute();
 expect(track.enabled).toBe(false);
});
test.each(["success","reject","stall","timeout","real-add"])("pending %s",async mode=>{
 const {h,track,engine,room,fire,active}=setup(mode);
 const before=engine.listeners(event);
 if(mode==="real-add") engine.addTrack=Object.getPrototypeOf(engine).addTrack;
 const gate=h.hold("negotiate");
 const pending=room.publishAudio(track).then(()=>"published",(e:Error)=>e.message);
 await settle();
 expect(engine.listenerCount(event)).toBe(before.length+1);
 if(mode!=="real-add") expect(h.reached("negotiate")).toBe(1);
 if(mode==="timeout") fire();
 else engine.emit(event,{trackSid:"TR_1"});
 expect(track.live).toBe(false);
 expect(h.log.indexOf("track:stop:"+mode)).toBeGreaterThanOrEqual(0);
 expect(h.log.indexOf("room:disconnect")).toBeGreaterThan(h.log.indexOf("track:stop:"+mode));
 await settle();
 expect(h.closed()).toBe(true);
 if(mode==="reject") gate.reject(Error("cancelled"));
 if(mode==="success") gate.resolve();
 await settle();
 if(mode==="stall"||mode==="real-add") fire();
 const result=await pending;
 expect(active()).toBe(false);
 expect(engine.listeners(event).filter((l:unknown)=>!before.includes(l))).toHaveLength(0);
 if(mode==="timeout"||mode==="stall") gate.resolve();
 await settle();
 console.log(mode,result,h.log);
 expect(h.room.localParticipant.trackPublications.size).toBe(0);
 expect(result).toBe(mode==="timeout"?"publish_failed":"publish_revoked");
});
test("104 rightful pending and settled owner, new track second call",async()=>{
 const a=setup("reuse"),b=setup("reuse");
 const hold=a.h.hold("negotiate");
 const pending=a.room.publishAudio(a.track);
 for(const owner of [a,b]) await expect(owner.room.publishAudio({...a.track})).rejects.toThrow("capture_unavailable");
 expect(a.track.live).toBe(true);
 hold.resolve();await pending;
 await expect(b.room.publishAudio(a.track)).rejects.toThrow("capture_unavailable");
 expect(a.track.live).toBe(true);
 expect(a.track.enabled).toBe(true);
 expect(a.h.reached("addTrack")).toBe(1);
 expect(b.h.reached("addTrack")).toBe(0);
 await a.room.disconnect();
 await b.room.publishAudio(b.track);
 expect(b.track.live).toBe(true);
 expect(b.h.reached("addTrack")).toBe(1);
 await b.room.disconnect();
});

import {createAudioQueue} from "../src/calls/audioQueue";
import {createLiveKitMedia} from "../src/calls/liveKitMedia";
import {START_MS} from "../test-support/callFakes";
import {FakeAudioBridge,joinRequest} from "../test-support/mediaFakes";

test("101 user requests mute through session before same-turn server unmute",async()=>{
 const {h,track,engine,room}=setup("session");
 const media=createLiveKitMedia({
   sessionId:"S1", environment:"test",createRoom:()=>room,
   audio:createAudioQueue(new FakeAudioBridge([])),
   capture:{requestPermission:async()=>"granted",acquire:async()=>track},
   captureEnabled:true,guard:{isInstalled:()=>true, protect:()=>undefined},
   sdk:{setLogLevel:()=>undefined},now:()=>START_MS,
 });
 const join=await media.join(joinRequest());
 join.beginCapture(); await settle();
 const [pub]=h.room.localParticipant.trackPublications.values();
 engine.emit("remoteMute",pub.trackSid,true); await settle();
 expect(track.enabled).toBe(false);
 expect(join.state().publication?.sdkTrackMuted).toBe(true);
 const before=h.native.calls.length;
 const mute=join.setMuted(true);
 engine.emit("remoteMute",pub.trackSid,false);
 await mute; await settle();
 const effects=h.native.calls.slice(before);
 expect(track.enabled).toBe(false);
 join.release(); await settle();
 expect(effects).not.toContain("enabled:session:true");
});

test.each(["on","publish"])("synchronous throw from %s must fail closed",async step=>{
 const {h,track,engine,room}=setup(step);
 const before=engine.listenerCount(event);
 const fail=()=>{throw Error("SDK detail")};
 if(step==="on") engine.on=fail;
 else h.room.localParticipant.publishTrack=fail;
 const result=await room.publishAudio(track).catch(e=>e.message);
 await settle();
 const actual={result,live:track.live,closed:h.closed(),extra:engine.listenerCount(event)-before};console.log(step,actual);
 await room.disconnect();
 expect(actual).toMatchObject({live:false,closed:true,result:expect.stringMatching(/^(capture_unavailable|publish_failed)$/)});
 expect(actual.extra).toBeLessThanOrEqual(0);
});
const entries=[
 ["T",{type:"transport",selectedCandidatePairId:"P"}],
 ["P",{type:"candidate-pair",localCandidateId:"L",remoteCandidateId:"R",state:"succeeded"}],
 ["L",{type:"local-candidate",candidateType:"host"}],
 ["R",{type:"remote-candidate",protocol:"tcp",port:17881}],
];
test.each(["membership","current","local","server"])("102 after await check %s",async mode=>{
 const {room,h,track,engine,active}=setup(mode);
 const first=await room.publishAudio(track);
 expect(active()).toBe(false);
 const [pub]=h.room.localParticipant.trackPublications.values();
 h.setStats(entries);
 expect(await room.readPublishTransport()).toEqual({transport:"tcp",remotePort:17881});
 const local = pub.track as unknown as { getRTCStatsReport(): Promise<unknown> };
 let resume: ((value: unknown) => void) | undefined;
 jest.spyOn(local,"getRTCStatsReport").mockImplementationOnce(()=>new Promise(r=>{resume=r}));
 const pending=room.readPublishTransport();
 expect(resume).toBeDefined();
 const pubs = h.room.localParticipant.trackPublications as unknown as Map<string, unknown>;
 if(mode==="membership") pubs.delete(pub.trackSid);
 if(mode==="current") await room.publishAudio(h.captureTrack("new"));
 if(mode==="local") await room.unpublish(first);
 if(mode==="server") engine.emit(event,{trackSid:pub.trackSid});
 resume?.(new Map(entries as [string, object][]));
 const answer=await pending;
 if(mode==="membership") pubs.set(pub.trackSid,pub);
 if(mode==="local"||mode==="server") expect(await room.readPublishTransport()).toBeNull();
 await room.disconnect();
 expect(answer).toBeNull();
});
test("revocation listener detached and timer cancelled on rejection despite disconnect failing",async()=>{
 const {room,h,track,engine,active}=setup("err");
 const count=engine.listenerCount(event);
 const gate=h.hold("negotiate");
 const disconnect=h.room.disconnect;
 h.room.disconnect=async()=>{throw Error("native")};
 const p=room.publishAudio(track);
 await settle();
 expect(engine.listenerCount(event)).toBe(count+1);
 gate.reject(Error("fail"));
 await expect(p).rejects.toThrow("publish_failed");
 expect(track.live).toBe(false);
 expect(engine.listenerCount(event)).toBe(count);
 expect(active()).toBe(false);
 h.room.disconnect=disconnect;await room.disconnect();
});
