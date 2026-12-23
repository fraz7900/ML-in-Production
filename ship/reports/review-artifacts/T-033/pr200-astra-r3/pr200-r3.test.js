// From projects/yaarian/apps/mobile run
// ../../node_modules/.bin/jest --runInBand --roots "$PWD" "$PWD/../../../../data/astra200r3" --modulePaths "$PWD/node_modules" "$PWD/../../node_modules" --runTestsByPath "$PWD/../../../../data/astra200r3/pr200-r3.test.js"
jest.mock("../../projects/yaarian/apps/mobile/node_modules/react/index.js", () => jest.requireActual("../../projects/yaarian/apps/mobile/test-support/reactShim").shimmedReact(jest.requireActual("../../projects/yaarian/apps/mobile/node_modules/react/index.js")));
jest.mock("expo-crypto", () => ({randomUUID: jest.fn()}));
jest.mock("expo-secure-store", () => ({}));
const {AppState}=require("react-native");
const {AppRoot}=require("../../projects/yaarian/apps/mobile/App");
const {SessionStore}=require("../../projects/yaarian/apps/mobile/src/session/sessionStore");
const {mountShimmed}=require("../../projects/yaarian/apps/mobile/test-support/reactShim");
const {app,KEY,HOUR,DAY,BASE,iso}=require("../../projects/yaarian/apps/mobile/test-support/pr200");
const {INSTALL_ID,jsonResponse}=require("../../projects/yaarian/apps/mobile/test-support/fixtures");
const {deferred,sessionOf,memoryStorage}=require("../../projects/yaarian/apps/mobile/test-support/storageFakes");
const {flush}=require("../../projects/yaarian/apps/mobile/test-support/mediaFakes");
const {REGISTER_FORM}=require("../../projects/yaarian/apps/mobile/test-support/scopeHarness");
const seed={...sessionOf("A"),expiresAt:iso(BASE+2*HOUR)};
const denied=()=>jsonResponse({error:"unauthorized"},401);
const eraseCount=storage=>storage.log.filter(x=>x==="delete "+KEY).length;
afterEach(()=>{jest.useRealTimers();jest.restoreAllMocks()});
async function mount(fetchImpl){
  jest.useFakeTimers({now:BASE,doNotFake:["setImmediate","nextTick","queueMicrotask"]});
  let active;
  jest.spyOn(AppState,"addEventListener").mockImplementation((_,listener)=>{
    active=()=>listener("active");return {remove(){}};
  });
  const storage=memoryStorage({"yaarian.installId":INSTALL_ID,[KEY]:JSON.stringify(seed)});
  const root=mountShimmed(AppRoot,{origins:{http:"https://api.example.test",ws:"wss://api.example.test"},store:new SessionStore(storage,()=>INSTALL_ID),fetchImpl});
  root.render();await flush();
  return {storage,root,wake:async()=>{active();await flush()}};
}
test.each([200,401])("281 AppRoot: late %i ignored, hourly boundary and timely 401",async status=>{
  const first=deferred();const fresh=iso(BASE+4*DAY);
  const fetchImpl=jest.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(jsonResponse({expiresAt:fresh},200)).mockResolvedValueOnce(denied());
  const {root,wake,storage}=await mount(fetchImpl);
  jest.advanceTimersByTime(10000);await flush();
  expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(true);
  for(const jump of [1,-1,2,-2,0]){jest.setSystemTime(BASE+jump*HOUR);await wake()}
  jest.advanceTimersByTime(HOUR-10001);await wake();expect(fetchImpl).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(1);await wake();expect(fetchImpl).toHaveBeenCalledTimes(2);
  first.resolve(status===401?denied():jsonResponse({expiresAt:iso(BASE+DAY)},200));await flush();
  expect(root.render().props.session.expiresAt).toBe(fresh);
  expect(JSON.parse(storage.data.get(KEY)).expiresAt).toBe(fresh);
  jest.advanceTimersByTime(HOUR);await wake();
  expect(eraseCount(storage)).toBe(1);expect(storage.data.has(KEY)).toBe(false);
  expect(root.render().props.session).toBeUndefined();
});
test.each([10,60])("302 offline start, online after 90 min with %i min awake",async minutes=>{
  const fetchImpl=jest.fn().mockRejectedValueOnce(new Error("offline")).mockImplementation(async()=>Date.now()>=Date.parse(seed.expiresAt)?denied():jsonResponse({expiresAt:iso(Date.now()+30*DAY)},200));
  const {root,wake,storage}=await mount(fetchImpl);
  jest.advanceTimersByTime(minutes*60000);jest.setSystemTime(BASE+1.5*HOUR);await wake();
  expect(fetchImpl).toHaveBeenCalledTimes(minutes===60?2:1);
  jest.advanceTimersByTime(HOUR);await wake();
  expect(eraseCount(storage)).toBe(minutes===60?0:1);
  expect(!!root.render().props.session).toBe(minutes===60);
});
test("301 timeout on stalled 401 body",async()=>{
  const body=deferred();const response=denied();response.text=jest.fn(()=>body.promise);
  const h=app({seed,reply:async()=>response});await h.auth.load();await flush();
  expect(response.text).toHaveBeenCalled();h.clock.advance(10000);await flush();
  body.resolve("{}");await flush();expect(h.auth.getView().state.kind).toBe("signedIn");
});
test("timely renewal and ordinary 401 at once close once",async()=>{
  const gate=deferred();const h=app({seed,reply:async()=>{await gate.promise;return denied()}});
  const ending=jest.spyOn(h.owner,"ending");await h.auth.load();
  const other=h.client.listFriends().catch(e=>e.status);gate.resolve();expect(await other).toBe(401);
  await flush();await h.auth.settled();expect(ending).toHaveBeenCalledTimes(1);expect(eraseCount(h.storage)).toBe(1);
});
test("282 joined loading, listener retries read failure once, no stale result after sign-out",async()=>{
  const h=app({seed});const first=deferred(),second=deferred();const key="get "+KEY;
  h.storage.gates.set(key,first.promise);const nested=[];let retry;
  h.auth.subscribe(()=>{const state=h.auth.getView().state.kind;
    if(state==="loading")nested.push(h.auth.load());
    if(state==="storageError")retry=h.auth.load();
  });
  const run=h.auth.load();expect(h.auth.load()).toBe(run);expect(nested[0]).toBe(run);
  await flush();expect(h.storage.log.filter(x=>x===key)).toHaveLength(1);
  h.storage.gates.set(key,second.promise);first.reject(Error("read"));await run;await flush();
  expect(retry).toBeDefined();expect(nested[1]).toBe(retry);expect(h.auth.load()).toBe(retry);
  expect(h.storage.log.filter(x=>x===key)).toHaveLength(2);
  const out=h.auth.signOut();second.resolve();await Promise.all([retry,out]);
  expect(h.auth.getView().state.kind).toBe("signedOut");expect(h.renewals()).toBe(0);
});
test("283 injected failed registration during pending read leaves loading",async()=>{
  const h=app({seed});const gate=deferred();h.storage.gates.set("get "+KEY,gate.promise);
  const load=h.auth.load();await flush();expect(h.storage.log).toContain("get "+KEY);
  const opened=jest.spyOn(h.owner,"opened").mockImplementationOnce(()=>{throw Error("hook")});
  await h.auth.register(REGISTER_FORM);expect(opened).toHaveBeenCalled();gate.resolve();await load;
  expect(h.auth.getView().state.kind).toBe("loading");expect(h.storage.data.has(KEY)).toBe(true);
});
test("321 drain timeout permits DELETE before the end reply",async()=>{
  const {createAudioQueue}=require("../../projects/yaarian/apps/mobile/src/calls/audioQueue");
  const {createCallRuntime}=require("../../projects/yaarian/apps/mobile/src/calls/callRuntime");
  const {FakeClock,FakeApi,incoming,ringing,view,settle}=require("../../projects/yaarian/apps/mobile/test-support/callFakes");
  const {FakeRoom,FakeCapture,FakeAudioBridge}=require("../../projects/yaarian/apps/mobile/test-support/mediaFakes");
  const {ME}=require("../../projects/yaarian/apps/mobile/test-support/fixtures");
  const h=app({seed});await h.auth.load();await flush();
  const log=[], clock=new FakeClock(), room=new FakeRoom(log), api=new FakeApi(log,{mode:"auto",now:clock.now});
  const scope=h.owner.current();
  const runtime=scope.owned("calls",()=>createCallRuntime({
    api,bus:scope.bus,selfId:ME,environment:"production",blockPeer:async()=>{},
    native:{audio:createAudioQueue(new FakeAudioBridge(log)),capture:new FakeCapture(log),createRoom:()=>room,
      sdk:{setLogLevel(){}},guard:{isInstalled:()=>true,protect(){}}},
    now:clock.now,setTimer:clock.setTimer,acceptEnabled:true
  }));
  const call=incoming(clock);
  runtime.controller.handleEvent(ringing(call));
  runtime.controller.accept(runtime.controller.snapshot().gen,call.id);
  await settle();api.last("accept").resolve(view({...call,state:"accepted"},true));await flush();
  const end=deferred();api.act=jest.fn(()=>end.promise);
  const pending=h.auth.signOut();await flush();
  expect(api.act.mock.calls.map(c=>c[1])).toEqual(["end"]);
  expect(room.disconnects).toBe(1);
  h.clock.advance(4999);await flush();expect(h.deletes()).toBe(0);
  h.clock.advance(1);await flush();expect(h.deletes()).toBe(1);await pending;
  end.resolve(view({...call,state:"ended"},true));await flush();
});
