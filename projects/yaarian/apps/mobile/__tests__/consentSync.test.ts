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

describe("consent changes are serialized per friendship (M4)", () => {
  it("replies in the order of the requests: enable then disable ends off (reviewer probe)", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    t.sync.flip(false);
    await tick();
    expect(t.puts.map((p) => p.enabled)).toEqual([true]); // one request in flight; the disable waits
    t.puts[0]!.answer.resolve(state(true, true));
    await tick();
    expect(t.puts.map((p) => p.enabled)).toEqual([true, false]);
    t.puts[1]!.answer.resolve(state(false));
    await tick();
    expect(t.sync.getSnapshot().view.checked).toBe(false);
    expect(t.sync.getSnapshot().server?.mine).toBe(false);
  });

  it("the enable reply arriving last can no longer leave the toggle on", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    t.sync.flip(false);
    await tick();
    t.puts[0]!.answer.resolve(state(true, true)); // the 'late' enable reply
    await tick();
    expect(t.sync.getSnapshot().view.checked).toBe(false); // shows the pending disable, not the old reply
    t.puts[1]!.answer.resolve(state(false));
    await tick();
    expect(t.sync.getSnapshot().view.checked).toBe(false);
  });

  it("quick flips collapse into the newest intent", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    t.sync.flip(false);
    t.sync.flip(true);
    await tick();
    t.puts[0]!.answer.resolve(state(true));
    await tick();
    expect(t.puts).toHaveLength(1); // the newest intent (on) is already what the server has
    expect(t.sync.getSnapshot().view.checked).toBe(true);
  });

  it("a refusal rolls back with a message and does not re-read", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    await tick();
    t.puts[0]!.answer.reject(new ApiError("not_warmed_up", 409));
    await tick();
    expect(t.sync.getSnapshot().view.checked).toBe(false);
    expect(t.sync.getSnapshot().notice).not.toBeNull();
    expect(t.api.getCallConsent).toHaveBeenCalledTimes(1); // only the first load
  });

  it.each([
    ["a network failure", new ApiError("network", 0)],
    ["a 5xx", new ApiError("internal", 503)],
    ["a malformed answer", new ApiError("invalid_response", 200)],
  ])("%s is ambiguous: the server state is re-read and wins", async (_name, failure) => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    await tick();
    t.puts[0]!.answer.reject(failure);
    await tick();
    expect(t.api.getCallConsent).toHaveBeenCalledTimes(2);
    t.gets[1]!.answer.resolve(state(true)); // the change had in fact been applied
    await tick();
    expect(t.sync.getSnapshot().view.checked).toBe(true);
  });

  it("a consent.updated event between request and reply is not clobbered by that older reply", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    await tick();
    t.sync.onEvent(state(true, true)); // newer than the request
    t.puts[0]!.answer.resolve(state(true, false)); // an older view of the same change
    await tick();
    // D-040 (F-T-018-301): the reply confirms; the event only queued the read. Nothing shows "mutual" until the read.
    expect(t.sync.getSnapshot().server).toEqual(state(true, false));
    expect(t.sync.getSnapshot().view).toMatchObject({ checked: true, note: null, canCall: false });
    expect(t.sync.getSnapshot().checking).toBe(true);
    expect(t.api.getCallConsent).toHaveBeenCalledTimes(2); // the disagreement is settled by the server
    t.gets[1]!.answer.resolve(state(true, true));
    await tick();
    expect(t.sync.getSnapshot().view.note).toBe("you can both call");
  });

  it("an event identical to the reply needs no extra read", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    await tick();
    t.sync.onEvent(state(true, false));
    t.puts[0]!.answer.resolve(state(true, false));
    await tick();
    expect(t.api.getCallConsent).toHaveBeenCalledTimes(1);
    expect(t.sync.getSnapshot().view.checked).toBe(true);
  });

  it("an event that arrives during the reconcile read wins over that read", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    await tick();
    t.puts[0]!.answer.reject(new ApiError("network", 0));
    await tick();
    t.sync.onEvent(state(true, true));
    t.gets[1]!.answer.resolve(state(false)); // an older read
    await tick();
    // D-040 (F-T-018-302): the older read is discarded, not applied; the event only queued a read that started after it.
    expect(t.api.getCallConsent).toHaveBeenCalledTimes(3);
    expect(t.sync.getSnapshot().server).toEqual(state(false));
    expect(t.sync.getSnapshot().checking).toBe(true);
    t.gets[2]!.answer.resolve(state(true, true));
    await tick();
    expect(t.sync.getSnapshot().server).toEqual(state(true, true));
    expect(t.sync.getSnapshot().checking).toBe(false);
  });

  it("a stale ON read that disagrees with the event is discarded as well: only the fresh read decides (F-T-018-302)", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    await tick();
    t.puts[0]!.answer.reject(new ApiError("network", 0));
    await tick();
    t.sync.onEvent(state(true, true));
    t.gets[1]!.answer.resolve(state(true, false)); // stale ON, not mutual: differs from the initial OFF and from the event
    await tick();
    expect(t.api.getCallConsent).toHaveBeenCalledTimes(3);
    expect(t.sync.getSnapshot().server).toEqual(state(false));
    expect(t.sync.getSnapshot().checking).toBe(true);
    t.gets[2]!.answer.resolve(state(true, true));
    await tick();
    expect(t.sync.getSnapshot().server).toEqual(state(true, true));
    expect(t.sync.getSnapshot().checking).toBe(false);
  });

  it("an event alone confirms nothing: the server value, the note and the call action wait for a read (F-T-018-301)", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    await tick();
    t.sync.onEvent(state(true, true));
    expect(t.sync.getSnapshot().server).toEqual(state(false));
    expect(t.sync.getSnapshot().view).toMatchObject({ note: null, canCall: false });
    expect(t.sync.getSnapshot().checking).toBe(true);
    t.puts[0]!.answer.resolve(state(true, false));
    await tick();
    t.gets[1]!.answer.resolve(state(true, false)); // the fresh read decides even though it differs from the event
    await tick();
    expect(t.sync.getSnapshot().server).toEqual(state(true, false));
    expect(t.sync.getSnapshot().view).toMatchObject({ note: null, canCall: false });
    expect(t.sync.getSnapshot().checking).toBe(false);
  });

  it("a refusal after an event rolls back to the event's state, not to the stale pre-flip snapshot", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    await tick();
    t.sync.onEvent(state(false, false, true)); // another device changed something meanwhile
    t.puts[0]!.answer.reject(new ApiError("conflict", 409));
    await tick();
    expect(t.sync.getSnapshot().server).toEqual(state(false, false, true));
    expect(t.sync.getSnapshot().view.checked).toBe(false);
  });

  it("events for another friendship are ignored, and a disposed sync ignores late replies", async () => {
    const t = await loaded(state(false));
    t.sync.onEvent({ ...state(true, true), friendshipId: "fshp_ZZZZZZZZZZZZZZZZZZZZZZ" } as CallConsentState);
    expect(t.sync.getSnapshot().server).toEqual(state(false));
    t.sync.flip(true);
    await tick();
    const seen = jest.fn();
    t.sync.subscribe(seen);
    t.sync.dispose();
    t.puts[0]!.answer.resolve(state(true));
    await tick();
    expect(seen).not.toHaveBeenCalled();
  });

  it("stays locked and does not send before warm-up or before the first load", async () => {
    const fake = fakeApi(state(false, false, false));
    const sync = new ConsentSync(fake.api as never, FRIENDSHIP);
    sync.flip(true);
    expect(fake.api.setCallConsent).not.toHaveBeenCalled();
    expect(sync.getSnapshot().view.enabled).toBe(false);
  });
});
