// Copy into apps/mobile/__tests__ in a scratch tree. All transport and storage are in memory.
import { AppState } from "react-native";
import { AppRoot } from "../App";
import { SessionStore } from "../src/session/sessionStore";
import { mountShimmed } from "../test-support/reactShim";
import { flush } from "../test-support/mediaFakes";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { app, BASE, DAY, HOUR, iso, KEY, hangs } from "../test-support/pr200";
import { sessionOf, memoryStorage, deferred } from "../test-support/storageFakes";

import { REGISTER_FORM } from "../test-support/scopeHarness";
const mockCleanup: Array<() => void> = [];
jest.mock("react", () => {
  const hooks = jest.requireActual("../test-support/reactShim").shimmedReact(jest.requireActual("react"));
  return {...hooks, useEffect: (effect: () => unknown) => hooks.useEffect(() => {
    const cleanup = effect();
    if (typeof cleanup === "function") mockCleanup.push(cleanup as () => void);
  })};
});
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
const seed = (left: number) => ({ ...sessionOf("A"), expiresAt: iso(BASE+left) });
const status = (code: number) => new Response(null,{status:code});
const ok = () => jsonResponse({expiresAt: iso(BASE+30*DAY)},200);
const pending = (h:ReturnType<typeof app>) => (h.clock as any).timers.size;
async function start(h:ReturnType<typeof app>) { await h.auth.load(); await flush(); }
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); mockCleanup.length=0; });

test.each([[false,false],[false,true],[true,true]])("401 remount, DELETE confirmed=%s, registered again=%s", async (confirmed,replacement) => {
  jest.useFakeTimers({now:BASE,doNotFake:["nextTick","setImmediate","queueMicrotask"]});
  jest.spyOn(AppState,"addEventListener").mockImplementation(() => ({remove() {}}) as any);
  const storage = memoryStorage({"yaarian.installId": INSTALL_ID, [KEY]:JSON.stringify(seed(DAY))});
  const mounts:number[]=[];
  let online=false, deleted=false;
  async function mount(id:number) {
    const store = new SessionStore(storage, () => INSTALL_ID);
    const root = mountShimmed(AppRoot as any, {origins:{http:"https://api.example.test",ws:"wss://api.example.test"},store,
      fetchImpl: async (url:string,init:RequestInit) => {
        if(init.method==="DELETE") {
          deleted=true;
          if(confirmed) return status(204);
          throw new Error("offline");
        }
        if(url.endsWith("/renew")){
          mounts.push(id);
          if(!online) throw new Error("offline");
          return confirmed ? status(401) : ok();
        }
        return jsonResponse({...sessionOf("B"),handle:"chai_liker",expiresAt:iso(BASE+30*DAY),ageAssurance:"declared"},201);
      }});
    root.render(); await flush();
    return {root, element:root.render() as any};
  }
  await mount(1);
  mockCleanup.splice(0).reverse().forEach(cleanup=>cleanup());
  jest.advanceTimersByTime(5000);
  const current=await mount(2);
  current.element.props.onSignOut(); await flush();
  expect(storage.data.has(KEY)).toBe(false);
  expect(deleted).toBe(true);
  online=true;
  if(replacement) {
    (current.root.render() as any).props.onSubmit({...REGISTER_FORM,handle:"chai_liker"}); await flush();
    expect(JSON.parse(storage.data.get(KEY)!).accountId===sessionOf("B").accountId).toBe(true);
  }
  jest.advanceTimersByTime(56000); await flush();
  jest.advanceTimersByTime(14000); await flush();
  const saved=storage.data.get(KEY);
  const who = saved === undefined ? "none" : JSON.parse(saved).accountId===sessionOf("A").accountId ? "old" : "new";
  expect({mounts,who}).toEqual({mounts:[1,2],who:replacement?"new":"none"});
});

test("402 429 headers received, body stalls, keep the hour", async()=>{
  const h=app({seed:seed(DAY),reply:async r=>({status:429,ok:false,headers:new Headers(),text:()=>hangs(r)}) as unknown as Response});
  await start(h);
  h.clock.advance(10000); await flush();
  const timers=pending(h);
  h.clock.advance(61000); await flush();
  expect([timers,h.renewals()]).toEqual([0,1]);
});

test("403 iOS absolute date timers, clock corrected after offline start",async()=>{
  let online=false;
  const h=app({seed:seed(15*60000),reply:async()=>online?ok():status(503)});
  h.clock.nowMs=BASE+2*HOUR;
  await start(h);
  expect(pending(h)).toBe(1);
  h.clock.nowMs=BASE+5000; h.clock.monotonicMs=5000;
  online=true; h.auth.onForeground(); await flush(); // socket opens
  for(let i=0;i<14;i++){h.clock.advance(60000);await flush();}
  expect(h.renewals()).toBeGreaterThan(1);
});

test("410 ten-second timeout at start, sixty-five seconds left",async()=>{
  let calls=0;
  let s=0; const h=app({seed:seed(65000),reply:async r=>++calls===1?hangs(r):s>=65?status(401):ok()});
  await start(h);
  for(s=1;s<=71;s++){h.clock.advance(1000);await flush();}
  expect([calls,h.auth.getView().state.kind]).toEqual([2,"signedIn"]);
});

test("404 short visits with network back after five seconds",async()=>{
  let online=false, successes=0;
  const h=app({seed:seed(19*DAY),reply:async()=>{
    if(h.clock.nowMs>=BASE+19*DAY) return status(401);
    if(!online) return status(503);
    successes++; return ok();
  }});
  for(let d=0;d<19;d++){
    online=false; h.clock.nowMs=BASE+d*DAY;
    if(!d) await start(h); else {h.auth.onForeground(); await flush();}
    h.clock.advance(5000); online=true; h.auth.onForeground(); await flush();
    h.clock.advance(40000); await flush();
  }
  h.clock.nowMs=BASE+19*DAY; h.auth.onForeground(); await flush();
  expect([successes,h.auth.getView().state.kind]).toEqual([0,"signedOut"]);
});

test("405 actual one day, apparent 22 days, offline at start",async()=>{
  let online=false;
  const h=app({seed:seed(DAY),reply:async()=>online?ok():status(503)});
  h.clock.nowMs=BASE-21*DAY; await start(h);
  online=true;
  for(let i=0;i<23;i++){h.clock.advance(HOUR); h.auth.onForeground();await flush();}
  expect([h.renewals(),pending(h)]).toEqual([1,0]);
});

test("406 hour after 429, online for last 45 minutes",async()=>{
  let online=false;
  const h=app({seed:seed(45*60000),reply:async()=>online?ok():status(429)});
  await start(h); online=true;
  for(let i=0;i<44;i++){h.clock.advance(60000);h.auth.onForeground();await flush();}
  expect([h.renewals(),pending(h)]).toEqual([1,0]);
});

test("407 date corrected repeatedly by more than one day",async()=>{
  const h=app({seed:seed(DAY),reply:async()=>status(429)});
  await start(h);
  for(let i=0;i<24;i++){h.clock.nowMs=BASE+(i%2?0:2*DAY);h.auth.onForeground();await flush();}
  expect(h.renewals()).toBe(13);
});
test("408 wrong 401 during automatic retry only",async()=>{
  let n=0;
  const h=app({seed:seed(DAY),reply:async()=>++n===1?status(503):new Response("<html/>",{status:401})});
  await start(h);h.clock.advance(61000);await flush();await h.auth.settled();
  expect([h.auth.getView().state.kind,h.storage.data.has(KEY)]).toEqual(["signedOut",false]);
});
test("409 failed load leaves inert check",async()=>{
  const h=app({seed:seed(DAY),reply:async()=>status(503)});
  await start(h);expect(pending(h)).toBe(1);
  const gate=deferred<void>();h.storage.gates.set("get "+KEY,gate.promise);
  const load=h.auth.load();await flush();gate.reject(new Error("read"));await load;
  const left=pending(h);h.clock.advance(61000);await flush();
  expect([h.auth.getView().state.kind,left,h.renewals()]).toEqual(["storageError",1,1]);
});
test("control 6h outage plus simultaneous triggers and recovery",async()=>{
  let online=false;
  const h=app({seed:seed(DAY),reply:async()=>online?ok():status(503)});
  await start(h);
  for(let i=1;i<=360;i++){
    online=i===360;h.clock.advance(60000);
    for(let j=0;j<20;j++)h.auth.onForeground();
    await flush();expect(pending(h)).toBe(online?0:1);
  }
  expect(h.renewals()).toBe(361);
  expect(h.auth.getView().state).toMatchObject({session:{expiresAt:iso(BASE+30*DAY)}});
});
test("control replacement while retry in flight",async()=>{
  const late=deferred<Response>();let calls=0;
  const h=app({seed:seed(DAY),reply:async r=>r.method==="DELETE"?status(204):++calls===2?late.promise:status(503)});
  await start(h); h.clock.advance(61000); await flush();
  expect(calls).toBe(2);await h.auth.signOut();await h.store.save({...sessionOf("B"),expiresAt:iso(BASE+30*DAY)});await start(h);
  late.resolve(status(401));await flush();h.clock.advance(61000);await flush();
  expect(h.auth.token()===sessionOf("B").sessionToken).toBe(true);
  expect(calls).toBe(3);
});

