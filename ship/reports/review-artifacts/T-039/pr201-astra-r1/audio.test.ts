import {createAndroidAudioBridge} from '../../projects/yaarian/apps/mobile/src/calls/androidAudioBridge';
import {createAudioQueue} from '../../projects/yaarian/apps/mobile/src/calls/audioQueue';
import {FakeClock} from '../../projects/yaarian/apps/mobile/test-support/callFakes';
const drain=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
const hang=()=>new Promise(()=>{});
function setup(overrides={}) {
  const clock=new FakeClock();
  const session={configureAudio:async()=>{}, startAudioSession:async()=>{},stopAudioSession:async()=>{},
    selectAudioOutput:async()=>{},getAudioOutputs:async()=>['earpiece'],...overrides};
  const bridge=createAndroidAudioBridge({session,now:clock.now,schedule:clock.setTimer});
  const queue=createAudioQueue(bridge);
  const a=queue.open({sessionId:'a',callId:'a',gen:1});
  const b=queue.open({sessionId:'b',callId:'b',gen:1});
  return {clock,session,bridge,queue,a,b};
}
test.each(['start','stop'])('F-T-039-461 %s must refuse a last read pending for over 250ms even if its timer has not run',async(op)=>{
  const {clock,queue,a,session}=setup();
  if(op==='stop')expect((await queue.start(a)).status).toBe('done');
  let answer;
  session.getAudioOutputs=jest.fn().mockImplementationOnce(hang).mockImplementationOnce(()=>new Promise(r=>answer=r));
  const pending=queue[op](a);
  await drain(); clock.advance(2000); await drain();
  expect(session.getAudioOutputs).toHaveBeenCalledTimes(2);
  expect(clock.pendingTimers()).toBe(1);
  clock.skip(1000); // JS suspended with final read in flight. Its result is delivered before overdue timer.
  answer(op==='start'?['earpiece']:[]);
  await drain(); clock.advance(0);
  expect((await pending).status).toBe('failed');
});
test.each(['throw','hang'])('start %s after dispatch followed by stop cannot release ownership',async(mode)=>{
 const {clock,queue,a,b,session}=setup({startAudioSession:jest.fn(mode==='hang'?hang:async()=>{throw Error('private')}),getAudioOutputs:async()=>[]});
 const pending=queue.start(a); const stop=queue.stop(a); const next=queue.start(b);
 await drain();clock.advance(2000);await drain();
 expect(await Promise.all([pending,stop,next])).toEqual(Array(3).fill({status:'failed'}));
 expect(session.startAudioSession).toHaveBeenCalledTimes(1);
});
test('sequential configure then start share 2s, next stop runs immediately',async()=>{
 const {clock,session,queue,a}=setup({startAudioSession:hang,stopAudioSession:jest.fn(async()=>{})});
 session.configureAudio=()=>new Promise(r=>clock.setTimer(r,1800));
 const p=queue.start(a);const stop=queue.stop(a);await drain();clock.advance(1800);await drain();
 clock.advance(199);await drain();expect(session.stopAudioSession).not.toHaveBeenCalled();
 clock.advance(1);await drain();expect(session.stopAudioSession).toHaveBeenCalledTimes(1);
 expect((await p).status).toBe('failed');expect((await stop).status).toBe('failed');
});
test('F-T-039-465 retry on same current lease after uncertain stop must not accept previous outputs',async()=>{
 let active=false,postedStop=false,starts=0;
 const {queue,a,clock}=setup({
   startAudioSession:async()=>{starts++; if(!active)active=true;}, // AudioSwitchManager.java:128 skips while non-null
   stopAudioSession:async()=>{postedStop=true;}, // main thread delayed
   getAudioOutputs:async()=>active?['earpiece']:[],
 });
 expect((await queue.start(a)).status).toBe('done');
 const stop=queue.stop(a);await drain();clock.advance(2000);await drain();
 expect((await stop).status).toBe('failed');
 expect(queue.isCurrent(a)).toBe(true);
 const result=await queue.start(a);
 expect(postedStop).toBe(true);
 active=false; // main thread finally runs queued stop, no new start was posted
 expect(result.status).not.toBe('done');
});
