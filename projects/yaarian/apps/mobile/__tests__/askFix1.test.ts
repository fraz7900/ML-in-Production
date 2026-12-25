// T-041 S7 P4 fix pass 1: the review's reproductions (F-T-041-2346, 2355, 2363 to 2366, 2326, 2328, 2416).
import { ApiError } from "../src/api/errors";
import { askWorld, CHOICE, flush, pass, view } from "../test-support/askWorld";
import { ask, CALL, event, failed, failedCreate, KEY2, listed, of, replied, req, run, slot, timer, yes, type Given } from "../test-support/askHarness";
import { CONNECTED_STATE, incoming, ringing } from "../test-support/callFakes";

jest.mock("../src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => true }),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));

let t: ReturnType<typeof askWorld>;
beforeEach(() => {
  t = askWorld();
});
afterEach(async () => {
  t.scope.close();
  await t.settleAll();
});

const readCall = async (n: number) => {
  t.gets(n).at(-1)!.resolve(view(n));
  await flush();
};
const after = (n: number) => ({ ends: t.ends(n).length, phase: t.runtime.snapshot().phase, slot: t.controller.snapshot().phase });
const stillJoining = { ends: 0, phase: "joining", slot: "joining" };

/** The first request is accepted, its join fails after `ms`, and the person closes the ending. */
async function firstJoinFails(ms: number) {
  await t.ask();
  await t.accept(1);
  await readCall(1);
  await pass(t.clock, ms);
  t.media.joins[0]!.reject(new Error("no room"));
  await flush();
  t.ends(1)[0]!.resolve(view(1, "ended"));
  await flush();
  t.runtime.dismiss();
}

describe("F-T-041-2355: the 25 s net of an earlier join", () => {
  it("does not end the next call while that one is being read", async () => {
    await firstJoinFails(15_000);
    await t.ask();
    await pass(t.clock, 9_800);
    await t.accept(2);
    await pass(t.clock, 400);
    await readCall(2);
    expect(after(2)).toEqual(stillJoining);
  });

  it("does not end the next call after a short first call that went well", async () => {
    await t.ask();
    await t.accept(1);
    await readCall(1);
    t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
    await flush();
    await pass(t.clock, 12_000);
    const { gen, callId } = t.controller.snapshot();
    t.controller.hangUp(gen, callId);
    t.ends(1)[0]!.resolve(view(1, "ended"));
    await flush();
    t.controller.dismiss(t.controller.snapshot().gen);
    await t.ask();
    await pass(t.clock, 12_800);
    await t.accept(2);
    await pass(t.clock, 400);
    await readCall(2);
    expect(after(2)).toEqual(stillJoining);
  });

  it("does not end the next call while a friend's ring holds the phone", async () => {
    await firstJoinFails(15_000);
    await t.ask();
    await pass(t.clock, 7_000);
    await t.accept(2);
    t.controller.handleEvent(ringing(incoming(t.clock)) as never);
    await readCall(2);
    await pass(t.clock, 4_000);
    expect(t.ends(2)).toHaveLength(0);
  });
});

describe("the join", () => {
  it("F-T-041-2363, 2607: beside a read that hangs a second is sent, and the first is broken off when one answers", async () => {
    await t.ask();
    await t.accept(1);
    await pass(t.clock, 3_100);
    expect([t.gets(1).length, t.gets(1)[0]!.signal!.aborted]).toEqual([2, false]);
    await readCall(1);
    expect([after(1), t.gets(1)[0]!.signal!.aborted]).toEqual([stillJoining, true]);
  });

  it("F-T-041-2363: and at once when the network is back", async () => {
    await t.ask();
    await t.accept(1);
    await pass(t.clock, 1_000);
    t.runtime.online();
    await flush();
    expect([t.gets(1).length, t.gets(1)[0]!.signal!.aborted]).toEqual([2, true]);
  });

  it("F-T-041-2364: a yes under a ring that was there already is given back with one End after 10 s", async () => {
    t.controller.handleEvent(ringing(incoming(t.clock)) as never);
    await t.ask();
    await t.accept(1);
    await pass(t.clock, 11_000);
    expect([t.runtime.snapshot().phase, t.ends(1).length]).toEqual(["noCall", 1]);
  });

  it("F-T-041-2365: sign-out waits for the joiner's own End", async () => {
    await t.ask();
    await t.accept(1);
    await pass(t.clock, 8_000);
    let out = false;
    void t.runtime.finish().then(() => (out = true));
    await flush();
    expect([t.ends(1).length, out]).toEqual([1, false]);
    t.ends(1)[0]!.resolve(view(1, "ended"));
    await flush();
    expect(out).toBe(true);
  });

  it("F-T-041-2366: a Cancel from inside a drawing, while the join is taken, ends the join with one End", async () => {
    t.controller.subscribe((snapshot) => {
      if (snapshot.phase === "joining") t.runtime.cancel();
    });
    await t.ask();
    await t.accept(1);
    await readCall(1);
    expect([t.ends(1).length, t.controller.snapshot().phase]).toEqual([1, "idle"]);
  });
});

describe("the door", () => {
  it("F-T-041-2346: `ask` says false when the tap is not taken", async () => {
    await t.ask();
    expect(t.runtime.ask({ ...CHOICE, name: "other" })).toBe(false);
  });

  it("a Close drawn for an ending does not end a call that a late yes has just begun to join", async () => {
    await t.ask();
    await pass(t.clock, 5_000);
    t.of(`GET /v1/talk-requests/treq_${"1".repeat(22)}`)[0]!.reject(new ApiError("not_found", 404));
    await flush();
    expect(t.runtime.snapshot().phase).toBe("noCall");
    await t.accept(1);
    t.runtime.dismiss();
    expect([t.runtime.snapshot().phase, t.ends(1).length]).toEqual(["joining", 0]);
  });
});

describe("the machine after a refusal or a 503", () => {
  const cancel: Given = { type: "cancel" };
  const over: Given = { type: "joinOver", callId: CALL, silent: false } as Given;
  const theirs = req({ id: `treq_${"P".repeat(22)}`, status: "accepted", callId: `call_${"P".repeat(22)}` });

  it("F-T-041-2326: a 409 to the same key after a 503 proves nothing is stored", () => {
    const done = run([ask, replied(req()), event(yes), over, { ...ask, key: KEY2, at: 1 } as Given, failedCreate("server"), event(theirs),
      timer("retry", 3), failed("create", "conflict"), cancel, listed(theirs)]);
    expect([done.state.phase, of(done.all, "endCall")]).toEqual(["none", []]);
  });
  it("F-T-041-2328: after two 503 the list is read before 'not sent'", () => {
    const done = run([ask, failedCreate("server"), timer("retry", 2), failedCreate("server")]);
    expect([done.state.phase, of(done.effects, "readList").length]).toEqual(["unsure", 1]);
    expect(run([listed()], done.state).state.phase).toBe("notSent");
  });
  it("F-T-041-2416: a 409 while I am in a call says nothing afterwards", () => {
    const done = run([ask, slot("talking"), failed("create", "conflict"), slot("free")]);
    expect([done.state.phase, done.state.refusal]).toEqual(["none", null]);
  });
});

describe("F-T-041-2356, 2363: what is left hanging", () => {
  it("an End without an answer is broken off after 10 s", async () => {
    await t.ask();
    await t.accept(1);
    t.runtime.cancel();
    await pass(t.clock, 9_900);
    expect(t.ends(1)[0]!.signal!.aborted).toBe(false);
    await pass(t.clock, 200);
    expect(t.ends(1)[0]!.signal!.aborted).toBe(true);
  });

  it("`online` ends the pause before the next read too", async () => {
    await t.ask();
    await t.accept(1);
    t.gets(1)[0]!.reject(new ApiError("network", 0));
    await flush();
    t.runtime.online();
    await flush();
    expect(t.gets(1)).toHaveLength(2);
  });
});
