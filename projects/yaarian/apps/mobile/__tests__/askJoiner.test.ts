// T-041 S7 P4b: the asker joins. The real call controller, runtime and machine; a stand-in server and room.
import type { PracticeCallApi, PracticeCallView, CallApi } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { createAskJoiner, type Joiner } from "../src/practice/askJoiner";
import type { PracticeApi } from "../src/practice/practiceApi";
import { createPracticeRuntime, type PracticeRuntime } from "../src/practice/PracticeRuntime";
import { CALL, ID, req, yes } from "../test-support/askHarness";
import { CONNECTED_STATE, elapse, endedEvent, FakeApi, FakeClock, FakeMedia, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND, INSTALL_ID, ME } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const VIEW = {
  call: {
    id: CALL, kind: "practice", requestId: ID, caller: ME, callee: FRIEND, language: "ur", state: "accepted",
    createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
  },
} as PracticeCallView;

type Calls = Parameters<typeof createAskJoiner>[0]["calls"];

function world(silent?: Partial<Calls>) {
  const clock = new FakeClock();
  const bus = new EventBus();
  const media = new FakeMedia([]);
  const reads: ReturnType<typeof deferred<PracticeCallView>>[] = [];
  const signals: AbortSignal[] = [];
  const ends: string[] = [];
  const takenBack: string[] = [];
  const acts: string[] = [];
  const never = <T>() => new Promise<T>(() => undefined);
  const practiceCalls: PracticeCallApi = { accept: never, get: never, end: (id) => (ends.push(id), Promise.resolve(VIEW)) };
  const friendApi = new FakeApi([], { mode: "manual", now: clock.now });
  const controller = new CallController({
    api: friendApi as CallApi, practiceApi: practiceCalls, selfId: ME, now: clock.now, setTimer: clock.setTimer, media,
    acceptEnabled: true, blockPeer: () => never(),
  });
  bus.subscribe((event) => controller.handleEvent(event));
  const api: PracticeApi = {
    create: () => Promise.resolve(req()), one: () => never(), list: () => never(),
    act: (id, action) => (acts.push(`${action} ${id}`), never()), ownState: () => never(), setRequests: () => never(),
  };
  const slots: string[] = [];
  const joiner: Joiner = createAskJoiner({
    calls: silent === undefined ? controller : { joinPractice: () => true, refresh: () => undefined, snapshot: () => controller.snapshot(), ...silent },
    read: (_callId, signal) => {
      signals.push(signal);
      const wait = deferred<PracticeCallView>();
      reads.push(wait);
      return wait.promise;
    },
    end: (id) => practiceCalls.end(id),
    takeBack: (id) => (takenBack.push(id), Promise.resolve()),
    bus, selfId: ME, setTimer: clock.setTimer, report: (slot) => (slots.push(slot), runtime.callSlot(slot)),
  });
  const runtime: PracticeRuntime = createPracticeRuntime({ api, endCall: (id) => practiceCalls.end(id), bus, selfId: ME, now: clock.now, setTimer: clock.setTimer, newKey: () => INSTALL_ID, joiner });
  controller.subscribe(joiner.observe);
  const accepted = async () => {
    runtime.ask({ to: FRIEND, name: "chai_lover", language: "ur", promptId: "practice_short" });
    await settle();
    bus.publish({ v: 1, eventId: "evt", type: "talk.request.updated", request: yes } as never);
  };
  const answer = async (value: PracticeCallView | ApiError) => {
    if (value instanceof ApiError) reads.at(-1)!.reject(value);
    else reads.at(-1)!.resolve(value);
    await settle();
  };
  const connect = async () => {
    media.joins[0]!.resolve(media.handle(CONNECTED_STATE));
    await settle();
  };
  const friendRings = () => controller.handleEvent(ringing(incoming(clock)) as never);
  const phase = () => runtime.snapshot().phase;
  return { signals, joiner, slots, clock, bus, media, reads, ends, takenBack, acts, controller, runtime, accepted, answer, connect, friendRings, phase };
}

describe("from the yes to the room", () => {
  it("reads the call, joins it under the asked person's name, and is done once connected", async () => {
    const t = world();
    await t.accepted();
    expect([t.reads.length, t.media.joins.length]).toEqual([1, 0]);
    await t.answer(VIEW);
    expect(t.controller.snapshot()).toMatchObject({ phase: "joining", callId: CALL, role: "caller", practice: { peerName: "chai_lover" } });
    await t.connect();
    expect([t.phase(), t.ends]).toEqual(["none", []]);
  });

  it("reads again after 1, 2 and 4 s, then sends one End", async () => {
    const t = world();
    await t.accepted();
    for (const pause of [1_000, 2_000, 4_000]) {
      await t.answer(new ApiError("network", 0));
      await elapse(t.clock, pause);
    }
    expect(t.reads).toHaveLength(4);
    await t.answer(new ApiError("network", 0));
    expect([t.ends, t.phase()]).toEqual([[CALL], "noCall"]);
  });

  it("gives a read that never answers 8 s", async () => {
    const t = world();
    await t.accepted();
    await elapse(t.clock, 8_000);
    expect([t.ends, t.phase()]).toEqual([[CALL], "noCall"]);
  });

  it.each([
    ["a 403", (t: ReturnType<typeof world>) => t.answer(new ApiError("forbidden" as never, 403))],
    ["a 404", (t: ReturnType<typeof world>) => t.answer(new ApiError("not_found", 404))],
    ["a call read as ended", (t: ReturnType<typeof world>) => t.answer({ call: { ...VIEW.call, state: "ended" } } as PracticeCallView)],
    ["`call.ended`", async (t: ReturnType<typeof world>) => t.bus.publish(endedEvent(CALL) as never)],
  ])("after %s there is no join and no End", async (_name, happens) => {
    const t = world();
    await t.accepted();
    await happens(t);
    expect([t.ends, t.media.joins.length, t.phase()]).toEqual([[], 0, "noCall"]);
  });

  it("sends no second End when the controller's join fails", async () => {
    const t = world();
    await t.accepted();
    await t.answer(VIEW);
    t.media.joins[0]!.reject(new Error("no room"));
    await settle();
    expect([t.ends, t.phase()]).toEqual([[CALL], "noCall"]);
  });
});

describe("a busy phone", () => {
  const busy = async () => {
    const t = world();
    t.friendRings();
    await t.accepted();
    return t;
  };

  it("waits, and joins once the other call is gone", async () => {
    const t = world();
    await t.accepted();
    t.friendRings();
    await t.answer(VIEW);
    expect(t.controller.snapshot().phase).toBe("incomingRinging");
    const { gen, callId } = t.controller.snapshot();
    t.controller.hangUp(gen, callId);
    t.controller.dismiss(t.controller.snapshot().gen); // an ended screen holds the slot until it is closed
    await elapse(t.clock, 2_000);
    expect(t.controller.snapshot()).toMatchObject({ phase: "joining", callId: CALL });
  });

  it("does not even read before the ring is gone: the machine holds the yes", async () => {
    const t = await busy();
    expect([t.reads.length, t.phase()]).toEqual([0, "joining"]);
  });

  it("after 10 s of waiting sends one End and leaves the ring alone", async () => {
    const t = world();
    await t.accepted();
    t.friendRings();
    await t.answer(VIEW);
    await elapse(t.clock, 10_000);
    expect([t.ends, t.media.joins.length, t.controller.snapshot().phase]).toEqual([[CALL], 0, "incomingRinging"]);
    expect(t.runtime.snapshot().phase).toBe("noCall");
  });
});

describe("Cancel while connecting", () => {
  it("while reading: one End of the runtime, and no join afterwards", async () => {
    const t = world();
    await t.accepted();
    t.runtime.cancel();
    await t.answer(VIEW);
    await elapse(t.clock, 30_000);
    expect([t.ends, t.takenBack, t.media.joins.length]).toEqual([[CALL], [], 0]);
  });

  it("once the controller holds it: taken back, and no End from here", async () => {
    const t = world();
    await t.accepted();
    await t.answer(VIEW);
    t.runtime.cancel();
    expect([t.takenBack, t.ends]).toEqual([[CALL], []]);
  });

  it("stops everything when the session ends", async () => {
    const t = world();
    await t.accepted();
    t.runtime.close();
    await t.answer(VIEW);
    await elapse(t.clock, 30_000);
    expect([t.ends, t.media.joins.length]).toEqual([[], 0]);
  });
});

describe("what the machine is told of the call slot", () => {
  it("counts its own call only once the word is said, and a ring as a ring", async () => {
    const t = world();
    await t.accepted();
    await t.answer(VIEW);
    expect(new Set(t.slots)).toEqual(new Set(["free"]));
    await t.connect();
    expect(t.slots.at(-1)).toBe("talking");

    const rung = world();
    rung.friendRings();
    expect(rung.slots.at(-1)).toBe("ringing");
  });
});

describe("a controller that holds the join and says nothing", () => {
  const held = async (calls: Partial<Calls> = {}) => {
    const t = world(calls);
    await t.accepted();
    await t.answer(VIEW);
    return t;
  };

  it("is left alone by the read's limit and by `call.ended`: that is the controller's to hear", async () => {
    const t = await held();
    t.bus.publish(endedEvent(CALL) as never);
    await elapse(t.clock, 9_000);
    expect([t.ends, t.takenBack, t.phase()]).toEqual([[], [], "joining"]);
  });

  it("is taken back by the net 25 s after it took the join, not before", async () => {
    const t = world({});
    await t.accepted();
    await elapse(t.clock, 6_000);
    await t.answer(VIEW);
    await elapse(t.clock, 24_000);
    expect(t.takenBack).toEqual([]);
    await elapse(t.clock, 1_000);
    expect([t.takenBack, t.ends, t.phase()]).toEqual([[CALL], [], "noCall"]);
  });

  it("is asked to read its calls again once when the phone is busy", async () => {
    const refresh = jest.fn();
    const t = await held({ joinPractice: () => false, refresh });
    await elapse(t.clock, 5_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("F-T-041-2368: only for its own call, and for as long as it says", () => {
  const joining = async () => {
    const t = world();
    await t.accepted();
    return t;
  };

  it("the end of another call does not give this one up", async () => {
    const t = await joining();
    t.bus.publish(endedEvent(`call_${"Z".repeat(22)}`) as never);
    expect(t.phase()).toBe("joining");
  });

  it("`stop` for another call stops nothing", async () => {
    const t = await joining();
    expect(t.joiner.stop(`call_${"Z".repeat(22)}`)).toBeNull();
    await t.answer(VIEW);
    expect(t.media.joins).toHaveLength(1);
  });

  it("Cancel breaks off the read that is out", async () => {
    const t = await joining();
    t.runtime.cancel();
    expect(t.signals[0]!.aborted).toBe(true);
  });

  it("an ended screen holds the phone, a ring waits 10 s, and `call.ended` counts while it waits", async () => {
    const t = world();
    await t.accepted();
    t.friendRings();
    const { gen, callId } = t.controller.snapshot();
    t.controller.hangUp(gen, callId);
    await t.answer(VIEW);
    await elapse(t.clock, 9_000);
    expect([t.media.joins.length, t.ends, t.phase()]).toEqual([0, [], "joining"]);
    t.bus.publish(endedEvent(CALL) as never);
    // Under a ring that I declined, not a call I took: the ending is there once its screen is closed (F-T-041-2632).
    expect([t.ends, t.phase()]).toEqual([[], "noCall"]);
  });

  it("a silent end of the join shows no ending", async () => {
    let over: (silent: boolean) => void = () => undefined;
    const t = world({ joinPractice: (join) => ((over = join.onOver), true) });
    await t.accepted();
    await t.answer(VIEW);
    over(true);
    expect(t.phase()).toBe("none");
  });
});
