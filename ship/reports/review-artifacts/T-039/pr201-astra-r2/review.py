from pathlib import Path
import os, subprocess, json
root=Path.cwd()
d=root/'data/review201'
app=root/'projects/yaarian/apps/mobile'
src=app/'src/calls'
art=Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-039/pr201-astra-r1')
os.environ['TMPDIR']=str(d)
os.environ.pop('EXPO_PUBLIC_APP_ENV',None)
jest=[str(root/'projects/yaarian/node_modules/.bin/jest'),'--runInBand','--cacheDirectory',str(d/'cache')]
def run(name,args):
    with (d/(name+'.log')).open('w') as log:
        result=subprocess.run(jest+args,cwd=app,stdout=log,stderr=subprocess.STDOUT)
    print(name,result.returncode,(d/(name+'.log')).read_text()[-400:],flush=True)
def mutant(key,file,old,new):
    source=(src/(file+'.ts')).read_text()
    assert source.count(old)==1,old
    source=source.replace(old,new).replace('from "../','from "../../projects/yaarian/apps/mobile/src/').replace('from "./','from "../../projects/yaarian/apps/mobile/src/calls/')
    (d/(key+'.ts')).write_text(source)
    test=(app/'__tests__'/(file+'.test.ts')).read_text().replace('../src/calls/'+file,'./'+key).replace('../src/','../../projects/yaarian/apps/mobile/src/').replace('../test-support/','../../projects/yaarian/apps/mobile/test-support/')
    (d/(key+'.test.ts')).write_text(test)
c='androidCapture'
a='androidAudioBridge'
n='nativeBridges'
mutant('m463',c,' || raw.readyState !== "live"','')
mutant('m464',c,'stream.release?.(false);','')
mutant('m464abort',c,'stopAll(tracks);\n        releaseStream(stream);','stopAll(tracks);')
mutant('m466',c,'        listener();\n      } catch {','        listener();\n      } catch { throw Error("fail");')
mutant('m501',c,'if (raw.readyState !== "live") stopNotified = true;','')
mutant('m502',a,'startDispatched = true; // F-T-039-481: set only when startAudioSession is actually called\n          return session.startAudioSession();','return session.startAudioSession().then(x=>{startDispatched=true;return x});')
mutant('m461',a,'return read.ok && predicate(read.value);','return false;')
mutant('mDev',n,'if (__DEV__ !== true) return false;','')
mutant('mPlatform',n,'return readPlatformOs() === "android";','return true;')
mutant('mMissing',n,'if (!process.env.EXPO_PUBLIC_APP_ENV) return false;','')
mutant('mEnv',n,'if (environment === null || !allowsLoopback(environment)) return false;','')
mutant('mSecond',n,'if (!androidDevBridgesAllowed()) throw new Error(UNAVAILABLE);','')
mutant('mAcquire',n,'loadGated(() => require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc"))','require("@livekit/react-native-webrtc")')
mutant('mShare',n,'if (!androidDevBridgesAllowed()) return createUnavailableNative(parts);','if (!androidDevBridgesAllowed()) return {...createUnavailableNative(parts),audio:devAudioQueue()};')
cap=(art/'capture.test.ts').read_text()
(d/'capture.test.ts').write_text(cap+"""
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
""")
audio=(art/'audio.test.ts').read_text().split("test.each(['start','stop'])")[0]
(d/'audio.test.ts').write_text(audio+"""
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
""")
config=json.dumps({'rootDir':str(d),'preset':'jest-expo'})
run('probes',['--config',config,'--json','--outputFile',str(d/'results.json')])
if (d/'results.json').exists():
 for s in json.loads((d/'results.json').read_text())['testResults']:
    print(Path(s['name']).name,s['status'],[t['title'][:55] for t in s['assertionResults'] if t['status']=='failed'][:6],s['message'][:160],flush=True)
run('app',[])
