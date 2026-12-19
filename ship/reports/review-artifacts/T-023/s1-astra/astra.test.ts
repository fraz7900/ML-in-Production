import type { CallConsentState } from "@yaarian/shared";

import { ApiError } from "../src/api/errors";
import { ConsentSync } from "../src/viewmodel/consentSync";
import { FRIENDSHIP } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const state = (mine: boolean, mutual = false, warmedUp = true): CallConsentState => ({ friendshipId: FRIENDSHIP, warmedUp, mine, mutual }) as CallConsentState;
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** An API whose consent PUTs and GETs each wait for the test to answer them. */
function fakeApi(initial: CallConsentState) {
  const puts: { enabled: boolean; answer: ReturnType<typeof deferred<CallConsentState>> }[] = [];
  const gets: { answer: ReturnType<typeof deferred<CallConsentState>> }[] = [];
  const api = {
    getCallConsent: jest.fn(() => {
      const answer = deferred<CallConsentState>();
      gets.push({ answer });
      return answer.promise;
    }),
    setCallConsent: jest.fn((input: { friendshipId: string; enabled: boolean }) => {
      const answer = deferred<CallConsentState>();
      puts.push({ enabled: input.enabled, answer });
      return answer.promise;
    }),
  };
  return { api, puts, gets, initial };
}

async function loaded(initial: CallConsentState) {
  const fake = fakeApi(initial);
  const sync = new ConsentSync(fake.api as never, FRIENDSHIP);
  const loading = sync.load();
  fake.gets[0]!.answer.resolve(initial);
  await loading;
  return { ...fake, sync };
}

// Copy into apps/mobile/__tests__ in a disposable checkout. Run jest --runInBand astra.test.ts.
it("1 detached ambiguous enable and failed GET still dispatch the pending disable without spinning", async () => {
  const t = await loaded(state(false));
  t.sync.flip(true);
  t.sync.flip(false);
  t.sync.dispose();
  t.puts[0]!.answer.reject(new Error("offline"));
  await tick();
  // Bound the failure stream. A tight retry loop would otherwise never yield on immediate rejections.
  for (let i=1; i<=4 && t.gets[i]; i++) {
    t.gets[i]!.answer.reject(new Error("offline"));
    await tick();
  }
  expect({reads:t.gets.length, sent:t.puts.map(p=>p.enabled)}).toEqual({reads:2, sent:[true,false]});
});

it("2 quick flips that coalesce leave no pending intent", async () => {
  const t = await loaded(state(false));
  t.sync.flip(true);
  t.sync.flip(false);
  t.sync.flip(true);
  t.puts[0]!.answer.resolve(state(true));
  await tick();
  expect(t.puts).toHaveLength(1);
  expect(t.sync.getSnapshot().desired).toBeNull();
});

it("3 an OFF hint while refreshing OFF invalidates a captured mutual result", async () => {
  const t = await loaded(state(false));
  // Other session enabled, ON event dropped. Refresh captures mutual. Other session disables.
  const refresh=t.sync.load();
  t.sync.onEvent(state(false));
  t.gets[1]!.answer.resolve(state(true,true));
  await refresh;
  await tick();
  expect(t.sync.getSnapshot().view).toMatchObject({checked:false, note:null,canCall:false});
  expect(t.gets).toHaveLength(3);
  t.gets[2]!.answer.resolve(state(false));
  await tick();
  expect(t.sync.getSnapshot().server).toEqual(state(false));
});

it("4 do not retire a newer disable against an unverified cache after a failed hint read", async () => {
  const t = await loaded(state(false));
  t.sync.onEvent(state(true,true));
  t.sync.flip(true);
  t.sync.flip(false);
  t.gets[1]!.answer.reject(new Error("offline"));
  await tick();
  // After recovery, a refresh confirms the other session's ON if the disable was never sent.
  if (t.puts.length===0) {
    const refresh=t.sync.load();
    t.gets[2]!.answer.resolve(state(true,true));
    await refresh;
  }
  expect(t.puts.map(p=>p.enabled)).toEqual([false]);
});

it("5 a newer accepted verification frees the pending disable even if a superseded GET hangs", async () => {
  const t = await loaded(state(false));
  t.sync.flip(true);
  t.sync.flip(false);
  t.puts[0]!.answer.reject(new Error("offline"));
  await tick();
  t.sync.onEvent(state(true,true));
  await tick();
  t.gets[2]!.answer.resolve(state(true,true)); // authoritative, GET 2 remains pending
  await tick();
  expect(t.sync.getSnapshot().checking).toBe(false);
  expect(t.puts.map(p=>p.enabled)).toEqual([true,false]);
});

it("6 one coalesced verification for repeated identical hints during an outstanding GET", async () => {
  const t = await loaded(state(false));
  for(let i=0;i<10;i++) t.sync.onEvent(state(true));
  // Allow one in progress plus one follow-up.
  expect(t.gets.length).toBeLessThanOrEqual(3);
});
