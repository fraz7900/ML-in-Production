from pathlib import Path
import subprocess, json, re, tempfile
root = Path(__file__).resolve().parents[1]
app = root/'projects/yaarian/apps/mobile'
scratch = Path(tempfile.mkdtemp(prefix='s4e-astra-', dir=root/'data'))
print(scratch,flush=True)
jest = [str(app.parents[1]/'node_modules/.bin/jest'), '--maxWorkers=2', '--cacheDirectory='+str(scratch/'cache')]
def run(args, name):
    proc = subprocess.run(jest+args, cwd=app, capture_output=True, text=True, timeout=65)
    out = proc.stdout+proc.stderr
    (scratch/(name+'.log')).write_text(out)
    print(name, proc.returncode, out[-330:],flush=True)
    return proc.returncode, out

probe = r"""
import {ApiClient} from "../src/api/client";
import {ErrorBody} from "../src/api/errors";
import {createCallApi} from "../src/calls/callApi";
import {createLiveKitMedia} from "../src/calls/liveKitMedia";
import {createAudioQueue} from "../src/calls/audioQueue";
import {FakeAudioBridge,FakeCapture,FakeRoom,flush} from "../test-support/mediaFakes";
import {TOKEN,jsonResponse} from "../test-support/fixtures";
import {callOverlayModel} from "../src/viewmodel/callUi";
import {makeHarness,acceptingCall,ringingOutgoing,view,callEvent,endedEvent,blockEvent,FRIEND,CONNECTED_STATE} from "../test-support/callFakes";
const status = c => callOverlayModel(c.snapshot(), {peerLabel:"Sana",acceptEnabled:true})?.status;
const ended = "The call ended.";
const longEnd = "Sana is not connected. The call ended.";
const absent = {...CONNECTED_STATE,peerPresent:false};
function native(h) {
 const room = new FakeRoom(h.log);
 h.media.join = createLiveKitMedia({
   sessionId:"S", environment:"test",createRoom:()=>room,
   audio:createAudioQueue(new FakeAudioBridge(h.log)),capture:new FakeCapture(h.log),captureEnabled:false,
   guard:{isInstalled:()=>true,protect:()=>{}},sdk:{setLogLevel:()=>{}},now:h.clock.now
 }).join;
 return room;
}
async function start(h, path) {
 const callee=path.startsWith("in");
 const {call}=await (callee?acceptingCall(h):ringingOutgoing(h));
 const accepted=view({...call,state:"accepted"},true);
 if(path.endsWith("Read")){h.controller.refresh();h.api.last("get").resolve(accepted)}
 else if(callee)h.api.last("accept").resolve(accepted);
 else h.controller.handleEvent(callEvent("call.accepted"));
 await flush();
 return call;
}
const codes=[...ErrorBody.shape.error.options.flatMap(g=>g.options),"future","network",null];
for (const path of ["out","in","outRead","inRead"]) {
 test(path+" 403 across API, provider, media and controller",async()=>{
  for (const code of codes) for(const retry of [false,true]){
    const h=makeHarness(), r=native(h);
    const fetchImpl=jest.fn(async()=>retry&&fetchImpl.mock.calls.length===1 ? jsonResponse({error:"internal"},503)
      : code===null ? new Response("bad",{status:403}) : jsonResponse({error:code},403));
    h.api.fetchRoomToken=createCallApi(new ApiClient({baseUrl:"https://api.example.test",getToken:()=>TOKEN,fetchImpl}),{environment:"test"}).fetchRoomToken;
    await start(h,path);
    if(retry){h.clock.advance(1000);await flush()}
    expect([code,status(h.controller),fetchImpl.mock.calls.length,r.connectCalls.length,h.clock.pendingTimers(),r.peerListeners.length,r.listeners.length])
        .toEqual([code,ended,retry?2:1,0,0,0,0]);
  }
 });
}
test("late token after event, read, destroy or local end cannot change text",async()=>{
 for(const how of ["event","read","destroy","local"]){
  const h=makeHarness({manualTokens:true}),r=native(h),c=h.controller;
  const call=await start(h,"in");
  expect(h.api.tokenRequests).toHaveLength(1);
  if(how==="event") c.handleEvent(endedEvent());
  if(how==="read"){c.refresh();h.api.last("get").resolve(view({...call,state:"ended"}));await flush()}
  if(how==="local")c.hangUp(c.snapshot().gen,call.id);
  if(how==="destroy")c.destroy();
  const before=c.snapshot();
  expect(status(c)).toBe(how==="destroy"?undefined:ended);
  h.api.tokenRequests[0].reject(new Error("late"));await flush();h.clock.advance(60000);
  expect(c.snapshot()).toEqual(before);
  expect([r.peerListeners.length,r.listeners.length,h.clock.pendingTimers()]).toEqual([0,0,0]);
 }
});
for(const how of ["event","read","block","local","destroy","lost","peerBlock","ownBlock"]){
 test(how+" timing and teardown after repeated returns",async()=>{
  for(const ms of [1000,1999,2000,19999,20000,20001]) {
   const h=makeHarness(),c=h.controller,room=h.media.handle(CONNECTED_STATE);
   const call=await start(h,"out");
   h.media.joins[0].resolve(room);await flush();
   for(const duration of [1999,2001,21000,1999]){
    room.change(absent);h.clock.advance(duration);
    expect(status(c)).toBe(duration<2000?"On a call with Sana":"Sana is not connected. Waiting…");
    room.change(CONNECTED_STATE);
    expect(h.clock.pendingTimers()).toBe(0);
   }
   room.change(absent);h.clock.advance(500);room.change({...absent});h.clock.advance(ms-500);
   expect(status(c)).toBe(ms<2000?"On a call with Sana":"Sana is not connected. Waiting…");
   let count=0;c.subscribe(()=>count++);
   if(how==="event"||how==="peerBlock") c.handleEvent({...endedEvent(),reason:how==="event"?"hangup":"ended"});
   if(how==="read"){c.refresh();h.api.last("get").resolve(view({...call,state:"ended"}));await flush()}
   if(how==="block")c.handleEvent(blockEvent(FRIEND));
   if(how==="ownBlock")void c.blockPeer(FRIEND);
   if(how==="local")c.hangUp(c.snapshot().gen,call.id);
   if(how==="destroy")c.destroy();
   if(how==="lost")room.change({...absent,roomConnected:false});
   const before=c.snapshot(), n=count;
   expect([room.released,room.listenerCount(),h.clock.pendingTimers()]).toEqual([1,0,0]);
   if(["read","event","peerBlock"].includes(how))expect(status(c)).toBe(ms>=20000?longEnd:ended);
   else expect(status(c)).not.toBe(longEnd);
   room.change(CONNECTED_STATE);room.change(absent);h.clock.advance(90000);c.handleEvent(endedEvent());await flush();
   expect([c.snapshot(),count]).toEqual([before,n]);
  }
 });
}
"""
def imports(src, base):
    return re.sub(r'from "(\.[^"]+)"',lambda m: 'from "'+str((base/m[1]).resolve())+'"',src)
check=scratch/'astra.test.ts'
check.write_text(imports(probe,app/'__tests__'))
cases=[
 ('tokenProvider','error.status === 403','error.status === 403 && error.code === "not_accepted"','s4eOpusR1'),
 ('CallController','PEER_GONE_SHOWN_MS = 2_000','PEER_GONE_SHOWN_MS = 2_001','callPeerAbsence'),
 ('CallController','>= PEER_ABSENT_END_MS','> PEER_ABSENT_END_MS','callPeerAbsence'),
 ('CallController','this.cancelPeerTimer();\n    this.cancelPeerTimer = noop;', 'this.cancelPeerTimer = noop;','callPeerAbsence')]
mutants=[]
for i,(mod,old,new,suite) in enumerate(cases):
    source=app/'src/calls'/(mod+'.ts')
    orig=source.read_text()
    assert orig.count(old)==1
    mutant=scratch/('change'+str(i)+'.ts')
    mutant.write_text(imports(orig.replace(old,new),source.parent))
    test=scratch/('mutation'+str(i)+'.test.ts')
    test.write_text('jest.mock("'+str(source.with_suffix(''))+'",()=>jest.requireActual("'+str(mutant)+'"));\n'+imports((app/'__tests__'/(suite+'.test.ts')).read_text(),app/'__tests__'))
    mutants.append(str(test))
import sys
base=0 if '--probes-only' in sys.argv else run([], 'mobile')[0]
options=['--modulePaths',str(app.parents[1]/'node_modules'),'--roots',str(app),str(scratch),'--runTestsByPath']
p,out=run(options+[str(check)],'probes')
if p: print(out[:1700])
m,out=run(options+mutants,'mutations')
print('\n'.join(s for s in out.splitlines() if 'FAIL ' in s or 'Expected:' in s or 'Received:' in s or 'failed to run' in s)[:1350])
if 'failed to run' in out:print(out[:750])
raise SystemExit(int(bool(base or p or not m or 'failed to run' in out or '4 failed, 4 total' not in out)))
