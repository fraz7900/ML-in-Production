// T-041 S7 P6a2: the asked person's join, take-back and sign-out. The real runtime, joiner and call controller.
import { ApiError } from "../src/api/errors";
import type { CallApi, PracticeCallApi, PracticeCallView } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import { EventBus, type BusEvent } from "../src/events/bus";
import { createAnswerJoiner } from "../src/practice/answerJoiner";
import { createAnswerRuntime, type AnswerRuntime } from "../src/practice/AnswerRuntime";
import type { PracticeApi } from "../src/practice/practiceApi";
import { CALL, ID, req } from "../test-support/askHarness";
import { CONNECTED_STATE, elapse, FakeApi, FakeClock, FakeMedia, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const CARD = req({ requester: FRIEND, recipient: ME });
const NEXT = { ...CARD, id: `treq_${"U".repeat(22)}`, createdAt: "2026-12-16T12:00:30.000Z" };
const MINE = {
  call: {
    id: CALL, kind: "practice", requestId: ID, caller: FRIEND, callee: ME, language: "ur", state: "accepted",
    createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
  },
  acceptedByThisSession: true,
} as PracticeCallView;

function world() {
  const clock = new FakeClock();
  const bus = new EventBus();
  const media = new FakeMedia([]);
  const sent: { op: string; signal?: AbortSignal; answer: ReturnType<typeof deferred<unknown>> }[] = [];
  const later = <T>(op: string, signal?: AbortSignal): Promise<T> => {
    const answer = deferred<unknown>();
    sent.push({ op, answer, ...(signal === undefined ? {} : { signal }) });
    return answer.promise as Promise<T>;
  };
  const api: PracticeApi = {
    create: () => later("create"), one: () => later("one"), list: () => later("list"),
    act: (_, action) => later(action), ownState: () => later("own"), setRequests: () => later("own"),
  };
  const calls: PracticeCallApi = {
    accept: (_, signal) => later("accept", signal), get: (_, signal) => later("get", signal), end: (_, signal) => later("end", signal),
  };
  const controller = new CallController({
    api: new FakeApi([], { mode: "manual", now: clock.now }) as CallApi, practiceApi: calls, selfId: ME, now: clock.now,
    setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: () => later("block"),
  });
  const refresh = jest.spyOn(controller, "refresh");
  bus.subscribe((event) => controller.handleEvent(event));
  const slots: string[] = [];
  const joiner = createAnswerJoiner({
    calls: controller, bus, selfId: ME, peerName: () => "chai_lover",
    report: (slot) => (slots.push(slot), runtime.callSlot(slot)),
  });
  const runtime: AnswerRuntime = createAnswerRuntime({
    api, calls, bus, selfId: ME, now: clock.now, setTimer: clock.setTimer, joiner,
    subscribeBlocks: (listener) => controller.subscribeBlocks(listener), readProfile: () => Promise.resolve({ handle: "chai_lover" }),
  });
  controller.subscribe(joiner.observe);
  const of = (op: string) => sent.filter((call) => call.op === op);
  const answer = async (op: string, value: unknown) => {
    of(op).at(-1)!.answer.resolve(value);
    await settle();
  };
  const publish = async (event: object) => {
    bus.publish({ v: 1, eventId: "evt", ...event } as unknown as BusEvent);
    await settle();
  };
  const tapped = async () => {
    await publish({ type: "talk.request.received", request: CARD });
    await publish({ type: "talk.request.received", request: NEXT });
    runtime.yes(ID);
  };
  /** A friend's call rings; `free` ends it and closes its screen. */
  const busy = () => controller.handleEvent(ringing(incoming(clock)) as never);
  const free = async () => {
    controller.hangUp(controller.snapshot().gen, controller.snapshot().callId);
    controller.dismiss(controller.snapshot().gen);
    await settle();
  };
  const connect = async () => {
    media.joins[0]!.resolve(media.handle(CONNECTED_STATE));
    await settle();
  };
  const counts = () => [of("end").length, of("decline").length];
  return { clock, slots, sent, of, answer, publish, tapped, busy, free, connect, counts, runtime, controller, media, refresh };
}

describe("the join", () => {
  it("joins the accepted call with the asker's name; connected, the next card stays hidden and no End goes out", async () => {
    const t = world();
    await t.tapped();
    await t.answer("accept", MINE);
    expect(t.controller.snapshot()).toMatchObject({ phase: "joining", callId: CALL, practice: { peerName: "chai_lover" } });
    const cards: unknown[] = [];
    t.runtime.subscribe((snapshot) => cards.push(snapshot.card));
    // Its own call is no "other call" while the join is out, and is one as soon as it is connected.
    expect(new Set(t.slots)).toEqual(new Set(["free"]));
    await t.connect();
    expect([cards.filter((card) => card !== null), t.runtime.snapshot().connecting, t.counts()]).toEqual([[], false, [0, 0]]);
    expect(t.slots.at(-1)).toBe("talking");
  });

  it("tries again after the pause when the controller does not take the join", async () => {
    const t = world();
    const join = jest.spyOn(t.controller, "joinPractice").mockReturnValueOnce(false);
    await t.tapped();
    await t.answer("accept", MINE);
    await elapse(t.clock, 1_000);
    expect([join.mock.calls.length, t.controller.snapshot().phase, t.counts()]).toEqual([2, "joining", [0, 0]]);
  });

  it("says that it could not be set up when the controller gives the join up", async () => {
    const t = world();
    await t.tapped();
    await t.answer("accept", MINE);
    t.media.joins[0]!.reject(new Error("no room"));
    await settle();
    expect([t.runtime.snapshot().text, t.counts()]).toEqual(["setup_failed", [1, 0]]);
  });

  it("Cancel while connecting takes the join back: the controller's one End, and no text", async () => {
    const t = world();
    await t.tapped();
    await t.answer("accept", MINE);
    t.runtime.cancel();
    await t.answer("end", MINE);
    await elapse(t.clock, 30_000);
    expect([t.counts(), t.controller.snapshot().overlay, t.runtime.snapshot().text]).toEqual([[1, 0], false, null]);
  });

  it("waits for a busy phone without declining its ring, reads it again once, and joins when it is free", async () => {
    const t = world();
    await t.tapped();
    t.busy();
    await t.answer("accept", MINE);
    await elapse(t.clock, 3_000);
    expect([t.controller.snapshot().phase, t.refresh.mock.calls.length, t.media.joins]).toEqual(["incomingRinging", 1, []]);
    await t.free();
    await elapse(t.clock, 1_000);
    expect(t.controller.snapshot()).toMatchObject({ phase: "joining", callId: CALL });
  });

  it("after 10 s with a busy phone ends the call it took, once", async () => {
    const t = world();
    await t.tapped();
    t.busy();
    await t.answer("accept", MINE);
    await elapse(t.clock, 10_000);
    expect([t.counts(), t.runtime.snapshot().text]).toEqual([[1, 0], "setup_failed"]);
  });

  it("does not join a call that the server ended while it waited, and sends it no End", async () => {
    const t = world();
    await t.tapped();
    t.busy();
    await t.answer("accept", MINE);
    await t.publish({ type: "call.ended", callId: CALL });
    await t.free();
    await elapse(t.clock, 1_000);
    expect([t.media.joins, t.counts(), t.runtime.snapshot().text]).toEqual([[], [0, 0], "setup_failed"]);
  });

  it("breaks off the repeated accept when the yes is given up, also before its own 10 s are over", async () => {
    const t = world();
    await t.tapped();
    t.of("accept")[0]!.answer.reject(new ApiError("network", 0));
    await settle();
    await elapse(t.clock, 1_000);
    const second = () => t.of("accept")[1]!.signal!.aborted;
    await elapse(t.clock, 8_000);
    expect(second()).toBe(false);
    await elapse(t.clock, 1_000);
    expect([second(), t.runtime.snapshot().text]).toEqual([true, "setup_failed"]);
  });
});

describe("a Block tapped on this phone", () => {
  /** A card of the person is up; each `tap` is one Block of them, answered by `say`. */
  async function carded() {
    const t = world();
    await t.publish({ type: "talk.request.received", request: CARD });
    const results: Promise<string>[] = [];
    const tap = async () => {
      results.push(t.controller.blockPeer(FRIEND));
      await settle();
    };
    const say = async (nth: number, error?: unknown) => {
      const { answer } = t.of("block")[nth]!;
      if (error === undefined) answer.resolve(undefined);
      else answer.reject(error);
      await settle();
    };
    const up = () => t.runtime.snapshot().card?.id ?? null;
    /** What a list read now brings. */
    const list = async () => {
      t.runtime.foreground();
      await t.answer("list", [CARD]);
      return up();
    };
    return { ...t, tap, say, up, list, results };
  }
  const refused = () => new ApiError("invalid_request", 400);

  it("takes the card off at the tap, and a refused one brings it back with a new list", async () => {
    const t = await carded();
    await t.tap();
    expect(t.up()).toBeNull();
    const lists = t.of("list").length;
    await t.say(0, refused());
    expect(t.of("list")).toHaveLength(lists + 1);
    await t.answer("list", [CARD]);
    expect([t.up(), await t.results[0]]).toEqual([ID, "failed"]);
  });

  it.each([
    ["stored", undefined],
    ["without an answer", new ApiError("network", 0)],
    ["answered with a 5xx", new ApiError("internal", 503)],
  ])("keeps the person away after a Block %s", async (_, error) => {
    const t = await carded();
    await t.tap();
    await t.say(0, error);
    expect(await t.list()).toBeNull();
  });

  it("waits for every Block of the person that is out before it lifts them", async () => {
    const t = await carded();
    await t.tap();
    await t.tap();
    await t.say(0, refused());
    expect(await t.list()).toBeNull();
    await t.say(1, refused());
    expect(await t.list()).toBe(ID);
  });

  it("does not lift a person one of whose Blocks was stored", async () => {
    const t = await carded();
    await t.tap();
    await t.tap();
    await t.say(1);
    await t.say(0, refused());
    expect(await t.list()).toBeNull();
  });

  it("does not lift a person the server says is blocked", async () => {
    const t = await carded();
    await t.tap();
    await t.publish({ type: "block.applied", accountId: FRIEND });
    await t.say(0, refused());
    expect(await t.list()).toBeNull();
  });

  it("with a join out: no next card of theirs in between, no text, and the controller's one End", async () => {
    const t = world();
    await t.tapped();
    await t.answer("accept", MINE);
    const cards: unknown[] = [];
    t.runtime.subscribe((snapshot) => cards.push(snapshot.card));
    void t.controller.blockPeer(FRIEND);
    await settle();
    t.of("block")[0]!.answer.reject(refused());
    await settle();
    expect([cards.filter((card) => card !== null), t.runtime.snapshot().text, t.counts()]).toEqual([[], null, [1, 0]]);
  });
});

describe("the card's own reads (P5a2)", () => {
  async function due() {
    const t = world();
    await t.publish({ type: "talk.request.received", request: CARD });
    await elapse(t.clock, Date.parse(CARD.expiresAt) - Date.parse(CARD.createdAt) + 2_000);
    expect(t.of("one")).toHaveLength(1);
    return t;
  }

  it("reads the card after its length, and the answer that it has ended takes it", async () => {
    const t = await due();
    await t.answer("one", { ...CARD, status: "closed" });
    expect(t.runtime.snapshot().card).toBeNull();
  });

  it("reads again 10 s after a read without an answer, and a 404 takes the card", async () => {
    const t = await due();
    t.of("one")[0]!.answer.reject(new ApiError("network", 0));
    await settle();
    await elapse(t.clock, 10_000);
    expect(t.of("one")).toHaveLength(2);
    t.of("one")[1]!.answer.reject(new ApiError("not_found", 404));
    await settle();
    expect(t.runtime.snapshot().card).toBeNull();
  });
});

describe("sign-out", () => {
  it("ends the call it accepted and could not join yet, declines nothing, and settles with that End", async () => {
    const t = world();
    await t.tapped();
    t.busy();
    await t.answer("accept", MINE);
    let settled = false;
    void t.runtime.finish().then(() => (settled = true));
    await settle();
    expect([t.counts(), settled, t.runtime.snapshot().card]).toEqual([[1, 0], false, null]);
    await t.answer("end", MINE);
    expect(settled).toBe(true);
    await elapse(t.clock, 60_000);
    expect(t.counts()).toEqual([1, 0]);
  });

  it("waits for an accept on its way and ends what it gives", async () => {
    const t = world();
    await t.tapped();
    let settled = false;
    void t.runtime.finish().then(() => (settled = true));
    await t.answer("accept", MINE);
    expect([t.counts(), settled]).toEqual([[1, 0], false]);
    await t.answer("end", MINE);
    expect(settled).toBe(true);
  });

  it("takes the card off at once and declines nothing", async () => {
    const t = world();
    await t.publish({ type: "talk.request.received", request: CARD });
    expect(t.runtime.snapshot().card).not.toBeNull();
    await t.runtime.finish();
    expect([t.runtime.snapshot().card, t.counts()]).toEqual([null, [0, 0]]);
  });

  it("F-T-041-2394: an End that had no answer just before goes out once more, and sign-out waits for it", async () => {
    const t = world();
    await t.tapped();
    t.runtime.cancel();
    await t.answer("accept", MINE);
    t.of("end")[0]!.answer.reject(new ApiError("network", 0));
    await settle();
    let settled = false;
    void t.runtime.finish().then(() => (settled = true));
    await settle();
    expect([t.of("end").length, settled]).toEqual([2, false]);
  });

  it("F-T-041-2394: also one that was still on its way, and once only", async () => {
    const t = world();
    await t.tapped();
    t.runtime.cancel();
    await t.answer("accept", MINE);
    let settled = false;
    void t.runtime.finish().then(() => (settled = true));
    for (const nth of [0, 1]) {
      expect(settled).toBe(false);
      t.of("end")[nth]!.answer.reject(new ApiError("internal", 503));
      await settle();
    }
    expect([t.of("end").length, settled]).toEqual([2, true]);
  });

  /** A yes taken and cancelled at once, and no End ever gets an answer: three tries, then it is given up. */
  async function givenUp() {
    const t = world();
    await t.tapped();
    t.runtime.cancel();
    await t.answer("accept", MINE);
    for (const pause of [1_000, 2_000, 0]) {
      t.of("end").at(-1)!.answer.reject(new ApiError("network", 0));
      await settle();
      await elapse(t.clock, pause);
    }
    expect(t.of("end")).toHaveLength(3);
    return t;
  }

  // F-T-041-2491: the 30 s count from the yes. At 28 s more the last End is younger than that, the call is not.
  it.each([["younger", 0, 1], ["older", 30_000, 0], ["older by its yes only", 28_000, 0]])(
    "F-T-041-2461: an End given up, %s than the server's 30 s, goes out at sign-out that often", async (_, wait, more) => {
      const t = await givenUp();
      await elapse(t.clock, wait);
      void t.runtime.finish();
      await settle();
      expect(t.of("end")).toHaveLength(3 + more);
      t.of("end").at(-1)!.answer.reject(new ApiError("network", 0));
      await settle();
      expect(t.of("end")).toHaveLength(3 + more);
    });

  it("F-T-041-2491: an End on its way at sign-out, failing when the call is past 30 s, is not sent again", async () => {
    const t = world();
    await t.tapped();
    t.runtime.cancel();
    await t.answer("accept", MINE);
    await elapse(t.clock, 28_000); // two Ends ran into their limit; the third is out
    void t.runtime.finish();
    await settle();
    const sent = t.of("end").length;
    await elapse(t.clock, 3_000);
    t.of("end").at(-1)!.answer.reject(new ApiError("network", 0));
    await settle();
    expect([sent, t.of("end").length]).toEqual([3, 3]);
  });

  it("F-T-041-2462: an End that the server refused is not sent again at sign-out", async () => {
    const t = world();
    await t.tapped();
    t.runtime.cancel();
    await t.answer("accept", MINE);
    t.of("end")[0]!.answer.reject(new ApiError("invalid_request", 400));
    await settle();
    await t.runtime.finish();
    expect(t.of("end")).toHaveLength(1);
  });

  it("F-T-041-2461: a call that the server has reported as ended is not ended again", async () => {
    const t = await givenUp();
    await t.publish({ type: "call.ended", callId: CALL });
    await t.runtime.finish();
    expect(t.of("end")).toHaveLength(3);
  });

  it("F-T-041-2403: a screen that throws stops neither the Block nor the End", async () => {
    const t = world();
    await t.tapped();
    await t.answer("accept", MINE);
    const thrown = (): never => {
      throw new Error("screen");
    };
    t.runtime.subscribe(thrown);
    t.controller.subscribe(thrown);
    t.controller.subscribeBlocks(thrown);
    const heard: unknown[] = [];
    t.controller.subscribeBlocks((peerId) => heard.push(peerId));
    void t.controller.blockPeer(FRIEND).catch(() => undefined);
    await settle();
    t.of("block")[0]?.answer.reject(new ApiError("invalid_request", 400));
    await settle();
    expect([t.of("block").length, t.counts(), heard]).toEqual([1, [1, 0], [FRIEND]]);
  });

  it("leaves a join that the controller has to the calls' own sign-out", async () => {
    const t = world();
    await t.tapped();
    await t.answer("accept", MINE);
    await t.runtime.finish();
    expect(t.counts()).toEqual([0, 0]);
  });

  it("sends nothing once closed, also for an accept that answers late", async () => {
    const t = world();
    await t.tapped();
    void t.runtime.finish();
    t.runtime.close();
    await t.answer("accept", MINE);
    expect(t.counts()).toEqual([0, 0]);
  });
});
