import { ApiError } from "../src/api/errors";
import { loadedHarness as loaded, receiptHarness, state, tick } from "../test-support/receiptHarness";

// T-028 slice 3b (D-106, D-111): consent runs on receipt-confirmed offers. Every PUT and GET answer is an offer that is
// confirmed by its own POST; an assertion that is not on the D-111 list is unchanged.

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
    t.hold();
    t.event(state(true, true)); // newer than the request: its POST is confirmed FIRST (D-106)
    t.puts[0]!.answer.resolve(state(true, false)); // an older view of the same change: its own POST waits and then conflicts
    await tick();
    t.posts[1]!.confirm();
    await tick();
    t.posts[2]!.confirm(); // the earlier PUT's X conflicts: the offer was issued at a base that has moved on
    await tick();
    // D-040 (F-T-018-301), D-111: the confirmed Y replaces the intermediate X. Nothing shows "mutual" until the read.
    expect(t.sync.getSnapshot().server).toEqual(state(true, true));
    expect(t.sync.getSnapshot().view).toMatchObject({ checked: true, note: null, canCall: false });
    expect(t.sync.getSnapshot().checking).toBe(true);
    expect(t.api.getCallConsent).toHaveBeenCalledTimes(2); // the disagreement is settled by the server
    t.release();
    t.gets[1]!.answer.resolve(state(true, true)); // a fresh read, confirmed: the same Y, so the note can show
    await tick();
    expect(t.sync.getSnapshot().view.note).toBe("you can both call");
  });

  it("an event identical to the reply needs no extra read", async () => {
    const t = await loaded(state(false));
    t.sync.flip(true);
    await tick();
    const echo = t.event(state(true, false)); // the writer's own echo shares the receipt of its PUT reply
    t.puts[0]!.answer.resolve(echo);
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
    t.event(state(true, true));
    t.gets[1]!.answer.resolve(state(false)); // an older read: its receipt was issued before the event's was confirmed
    await tick();
    // D-040 (F-T-018-302), D-111: the confirmed event Y replaces the intermediate OFF; the older read's receipt
    // conflicts, so only the fresh read decides.
    expect(t.api.getCallConsent).toHaveBeenCalledTimes(3);
    expect(t.sync.getSnapshot().server).toEqual(state(true, true));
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
    t.event(state(true, true));
    t.gets[1]!.answer.resolve(state(true, false)); // stale ON, not mutual: differs from the initial OFF and from the event
    await tick();
    expect(t.api.getCallConsent).toHaveBeenCalledTimes(3);
    expect(t.sync.getSnapshot().server).toEqual(state(true, true)); // D-111: the confirmed event, not the stale read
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
    t.hold();
    t.event(state(true, true));
    expect(t.sync.getSnapshot().server).toEqual(state(false));
    expect(t.sync.getSnapshot().view).toMatchObject({ note: null, canCall: false });
    expect(t.sync.getSnapshot().checking).toBe(true);
    t.puts[0]!.answer.resolve(state(true, false));
    await tick();
    t.posts[1]!.confirm(); // D-111: the event's Y is confirmed first and shown as the confirmed value...
    await tick();
    expect(t.sync.getSnapshot().server).toEqual(state(true, true));
    expect(t.sync.getSnapshot().view).toMatchObject({ note: null, canCall: false }); // ...but nothing shows while X is unresolved
    t.posts[2]!.confirm(); // the old PUT's X conflicts
    await tick();
    t.release();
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
    t.event(state(false, false, true)); // another device changed something meanwhile
    t.puts[0]!.answer.reject(new ApiError("conflict", 409));
    await tick();
    expect(t.sync.getSnapshot().server).toEqual(state(false, false, true));
    expect(t.sync.getSnapshot().view.checked).toBe(false);
  });

  it("events for another friendship are ignored, and a disposed sync ignores late replies", async () => {
    const t = await loaded(state(false));
    t.event({ ...state(true, true), friendshipId: "fshp_ZZZZZZZZZZZZZZZZZZZZZZ" } as never);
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
    const t = receiptHarness();
    t.sync.flip(true);
    expect(t.api.setCallConsent).not.toHaveBeenCalled();
    expect(t.sync.getSnapshot().view.enabled).toBe(false);
  });
});
