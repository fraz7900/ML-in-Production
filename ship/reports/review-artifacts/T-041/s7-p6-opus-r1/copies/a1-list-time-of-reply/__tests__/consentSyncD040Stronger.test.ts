// T-023 slice 1 fix pass 1 (F-T-023-7): the reviewer probe 7 (s1-astra/stronger.test.ts), committed as is. It passes at 08d4877
// and must fail for the "transient" and "ignore-contrary" mutants of s1-astra/mutants.py.
import type { CallConsentState } from "@yaarian/shared";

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

it.each([true,false])("7 D-040 after an event, ambiguous PUT = %s, the fresh GET disagrees with both hint and cache", async ambiguous=>{
  const t=await loaded(state(false));
  t.sync.flip(true);
  if (ambiguous) {
    t.puts[0]!.answer.reject(new Error("offline"));
    await tick();
  }
  t.sync.onEvent(state(true,true));
  expect(t.sync.getSnapshot()).toMatchObject({server:state(false),checking:true,view:{note:null,canCall:false}});
  if (ambiguous) t.gets[1]!.answer.resolve(state(false));
  else t.puts[0]!.answer.resolve(state(true));
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({server:state(!ambiguous),checking:true,view:{note:null,canCall:false}});
  const fresh=state(ambiguous);
  t.gets[ambiguous?2:1]!.answer.resolve(fresh);
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({server:fresh,checking:false,view:{checked:ambiguous,note:null,canCall:false}});
});
