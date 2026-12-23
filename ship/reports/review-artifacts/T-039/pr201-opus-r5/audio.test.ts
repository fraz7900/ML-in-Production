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

for (const op of ['start','stop'])for(const late of [false,true])for(const revoke of [false,true]){
 test('wake '+op+' late='+late+' revoke='+revoke,async()=>{
  let active=false, answer; const calls=[];
  const {clock,queue,a,b,session}=setup({startAudioSession:async()=>{calls.push('start');active=true},stopAudioSession:async()=>{calls.push('stop');active=false}});
  if(op==='stop')expect((await queue.start(a)).status).toBe('done');
  const read=async()=>active?['earpiece']:[];
  session.getAudioOutputs=jest.fn(read).mockImplementationOnce(hang).mockImplementationOnce(()=>new Promise(r=>{const snapshot=active?['earpiece']:[];answer=()=>r(snapshot)}));
  const pending=queue[op](a);await drain();clock.advance(2000);await drain();
  expect(session.getAudioOutputs).toHaveBeenCalledTimes(2);
  if(revoke)queue.close(a);
  const stop=revoke&&op==='start'?queue.stop(a):null;
  if(late)clock.advance(250);else clock.skip(5000);
  await drain();answer();await drain();clock.advance(0);await drain();
  expect((await pending).status).toBe(late?'failed':revoke&&op==='start'?'stale':'done');
  if(stop)await stop;
  if(!revoke&&op==='start'){expect(active).toBe(true);queue.close(a);await queue.stop(a)}
  expect(active).toBe(false);
  const next=await queue.start(b);
  expect(next.status).toBe(late&&op==='start'?'failed':'done');
  expect(active).toBe(next.status==='done');if(active)await queue.stop(b);
  expect(active).toBe(false);
 });
}
for(const mode of ['hang','reject','throw'])test(mode+' start leaves stop uncertain',async()=>{
 const {queue,a,b,clock}=setup({startAudioSession:()=>{if(mode==='throw')throw Error();return mode==='hang'?hang():Promise.reject(Error())},getAudioOutputs:async()=>[]});
 const seq=[queue.start(a),queue.stop(a),queue.start(b)];await drain();clock.advance(2000);await drain();
 expect(await Promise.all(seq)).toEqual(Array(3).fill({status:'failed'}));
});
