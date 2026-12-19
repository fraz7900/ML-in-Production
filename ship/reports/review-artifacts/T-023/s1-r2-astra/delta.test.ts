import type { CallConsentState } from "@yaarian/shared";
import { ConsentSync } from "../src/viewmodel/consentSync";
import { FRIENDSHIP as friendshipId } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const off = { friendshipId, warmedUp:true, mine:false, mutual:false } as CallConsentState;
const on = { ...off, mine:true, mutual:true };
const tick = () => jest.advanceTimersByTimeAsync(0);
beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

async function ready(initial = off) {
  const gets: ReturnType<typeof deferred<CallConsentState>>[] = [];
  const puts: boolean[] = [];
  const reply = deferred<CallConsentState>();
  const sync = new ConsentSync({
    getCallConsent: () => {
      const d = deferred<CallConsentState>();
      gets.push(d);
      return d.promise;
    },
    setCallConsent: ({enabled}) => { puts.push(enabled); return reply.promise; },
  },friendshipId);
  const loading = sync.load();
  gets[0]!.resolve(initial);
  await loading;
  return { sync, gets, puts, reply };
}

it("3 OFF delivered during detached refresh must invalidate old mutual ON on attach",async()=>{
  const {sync,gets} = await ready();
  const loading = sync.load();
  sync.dispose();
  sync.onEvent(off);
  gets[1]!.resolve(on);
  await loading;
  sync.attach();
  expect(sync.getSnapshot()).toMatchObject({server:off,checking:true,view:{note:null,canCall:false}});
  expect(gets).toHaveLength(3);
});

it("4 OFF pending at timeout is sent even when it equals cache",async()=>{
  const {sync,puts} = await ready();
  sync.onEvent(on);
  sync.flip(true);
  sync.flip(false);
  await jest.advanceTimersByTimeAsync(5000);
  expect(puts).toEqual([false]);
});

it("5 a discarded verification must not renew the 5 second disable deadline",async()=>{
  const {sync,gets,puts} = await ready(on);
  const mineOnly = {...on, mutual:false};
  sync.onEvent(mineOnly);
  sync.flip(false);
  await jest.advanceTimersByTimeAsync(4900);
  sync.onEvent(on);
  gets[1]!.resolve(mineOnly);
  await tick();
  await jest.advanceTimersByTimeAsync(100);
  expect(puts).toEqual([false]);
});

it("6 conflicting bursts coalesce into one follow-up",async()=>{
  const {sync,gets} = await ready();
  sync.onEvent(on);
  for(let i=0;i<20;i++) sync.onEvent(i%2?on:off);
  expect(gets).toHaveLength(2);
  gets[1]!.resolve(on);
  await tick();
  expect(gets).toHaveLength(3);
  gets[2]!.resolve(off);
  await tick();
  expect(gets).toHaveLength(3);
  expect(sync.getSnapshot()).toMatchObject({server:off,checking:false});
});

it("detached write retains OFF despite matching ON echo",async()=>{
  const {sync,gets,reply} = await ready();
  sync.flip(true);
  sync.dispose();
  sync.onEvent(off);
  sync.onEvent(on);
  reply.resolve(on);
  await tick();
  expect(gets).toHaveLength(1);
  sync.attach();
  expect(sync.getSnapshot().checking).toBe(true);
  expect(gets).toHaveLength(2);
});

it("detaching retains live retry across early reattach",async()=>{
  const {sync,gets} = await ready();
  sync.onEvent(on);
  gets[1]!.reject(new Error("offline"));
  await tick();
  sync.dispose();
  await jest.advanceTimersByTimeAsync(999);
  sync.attach();
  expect(gets).toHaveLength(2);
  await jest.advanceTimersByTimeAsync(1);
  expect(gets).toHaveLength(3);
});

it("idle detached explicit load starts no request",async()=>{
  const {sync,gets} = await ready();
  sync.dispose();
  void sync.load();
  expect(gets).toHaveLength(1);
});

it("8 stale rejected verification after accepted refresh cannot delay OFF",async()=>{
  const {sync,gets} = await ready();
  sync.onEvent(on);
  const loading = sync.load();
  gets[2]!.resolve(on);
  await loading;
  gets[1]!.reject(new Error("offline"));
  await tick();
  sync.onEvent(off);
  expect(gets).toHaveLength(4);
});

it("5 timeout requires one fresh read even if reply matches the hint",async()=>{
  const {sync,gets,puts,reply} = await ready(on);
  sync.onEvent(off);
  sync.flip(false);
  await jest.advanceTimersByTimeAsync(5000);
  expect(puts).toEqual([false]);
  reply.resolve(off);
  await tick();
  gets[1]!.resolve(on);
  await tick();
  expect(sync.getSnapshot().server).toEqual(off);
  expect(gets).toHaveLength(3);
});

it("3 ignored ON while detached can erase the queued OFF",async()=>{
  const {sync,gets,puts,reply} = await ready();
  sync.flip(true);
  sync.flip(false);
  reply.reject(new Error("offline"));
  await tick();
  // Verification captures OFF, another session enables, then our queued OFF is still due.
  sync.dispose();
  sync.onEvent(on);
  gets[1]!.resolve(off);
  await tick();
  await jest.advanceTimersByTimeAsync(5000);
  expect(puts).toEqual([true,false]);
});

it("5 a late answer distinct from cache is discarded, one fresh GET follows",async()=>{
  const {sync,gets,puts,reply} = await ready();
  sync.flip(true);
  sync.flip(false);
  reply.reject(new Error("offline"));
  await tick();
  await jest.advanceTimersByTimeAsync(4999);
  expect(puts).toEqual([true]);
  await jest.advanceTimersByTimeAsync(1);
  expect(puts).toEqual([true,false]);
  // Both PUTs fail ambiguously in this fake.
  expect(gets).toHaveLength(3);
  gets[1]!.resolve(on);
  await tick();
  expect(sync.getSnapshot()).toMatchObject({server:off,checking:true});
  gets[2]!.resolve(off);
  await tick();
  expect(sync.getSnapshot()).toMatchObject({server:off,checking:false});
  expect(gets).toHaveLength(3);
});
