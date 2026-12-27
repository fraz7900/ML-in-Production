// T-041 S7 P6a1: the asked person's runtime against a stand-in server. Nothing creates it yet; joining is P6a2.
import type { TalkRequest } from "@yaarian/shared";

import { ApiError } from "../src/api/errors";
import type { PracticeCallApi, PracticeCallView } from "../src/calls/callApi";
import { EventBus, type BusEvent } from "../src/events/bus";
import { createAnswerRuntime, type AnswerJoiner, type AnswerPort } from "../src/practice/AnswerRuntime";
import type { PracticeApi } from "../src/practice/practiceApi";
import { createTimers } from "../src/practice/runtimeParts";
import { CALL, ID, req } from "../test-support/askHarness";
import { elapse, FakeClock, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const CARD = req({ requester: FRIEND, recipient: ME });
const MINE = { call: { id: CALL, state: "accepted" }, acceptedByThisSession: true } as PracticeCallView;
const offline = () => new ApiError("network", 0);
const conflict = () => new ApiError("conflict", 409);
type Op = "list" | "one" | "act" | "accept" | "get" | "end";

function world() {
  const clock = new FakeClock();
  const sent: { op: Op; args: unknown; signal?: AbortSignal; answer: ReturnType<typeof deferred<unknown>> }[] = [];
  const later = <T>(op: Op, args?: unknown, signal?: AbortSignal): Promise<T> => {
    const answer = deferred<unknown>();
    sent.push({ op, args, answer, ...(signal === undefined ? {} : { signal }) });
    return answer.promise as Promise<T>;
  };
  const api: PracticeApi = {
    create: () => later("list"), one: (id) => later("one", id), list: () => later("list"),
    act: (id, action) => later("act", [id, action]), ownState: () => Promise.reject(new Error("not asked")), setRequests: () => Promise.reject(new Error("not asked")),
  };
  const calls: PracticeCallApi = {
    accept: (id, signal) => later("accept", id, signal), get: (id, signal) => later("get", id, signal),
    end: (id, signal) => later("end", id, signal),
  };
  const bus = new EventBus();
  const joins: { call: PracticeCallView["call"]; port: AnswerPort }[] = [];
  let taken: Promise<unknown> | null = null;
  const joiner: AnswerJoiner = {
    join: (_, call, port) => joins.push({ call, port }),
    stop: () => taken,
    busy: () => undefined,
    close: jest.fn(),
  };
  let wall = 0;
  const now = () => clock.now() + wall;
  const runtime = createAnswerRuntime({ api, calls, bus, selfId: ME, now, setTimer: clock.setTimer, joiner,
    subscribeBlocks: () => () => undefined, readProfile: () => Promise.resolve({ handle: "chai_lover" }) });
  // The stand-in joiner never says `held`: these tests are about the requests.
  const of = (op: Op) => sent.filter((call) => call.op === op);
  const answer = async (op: Op, value: unknown) => {
    of(op).at(-1)!.answer.resolve(value);
    await settle();
  };
  const fail = async (op: Op, error: unknown = offline()) => {
    of(op).at(-1)!.answer.reject(error);
    await settle();
  };
  const publish = async (event: object) => {
    bus.publish({ v: 1, eventId: "evt", ...event } as unknown as BusEvent);
    await settle();
  };
  const carded = (request: TalkRequest = CARD) => publish({ type: "talk.request.received", request });
  const tapped = async () => {
    await carded();
    runtime.yes(ID);
  };
  /** The yes is through and the join is out. */
  const joining = async () => {
    await tapped();
    await answer("accept", MINE);
  };
  const shown = () => runtime.snapshot();
  return {
    clock, sent, of, answer, fail, publish, carded, tapped, joining, shown, runtime, joins, joiner,
    take: (promise: Promise<unknown>) => (taken = promise),
    setBack: (ms: number) => (wall = -ms),
  };
}

describe("the card", () => {
  it("reads the list at start, at the socket's opening and in front, and draws what an event brings", async () => {
    const t = world();
    t.runtime.online();
    t.runtime.foreground();
    expect(t.of("list")).toHaveLength(3);
    await t.answer("list", [CARD]);
    expect(t.shown()).toEqual({ card: CARD, name: "chai_lover", more: 0, inCall: false, answering: null, connecting: false, text: null });
    await t.publish({ type: "talk.request.updated", request: { ...CARD, status: "cancelled" } });
    expect(t.shown().card).toBeNull();
  });

  it("takes a later list also when the phone's clock was set back", async () => {
    const t = world();
    await t.answer("list", [CARD]);
    t.clock.advance(1_000);
    t.runtime.foreground(); // a later moment that the runtime has seen
    t.setBack(60_000);
    t.runtime.foreground();
    await t.answer("list", []);
    expect(t.shown().card).toBeNull();
  });

  it("declines at Not now, and tells each change once", async () => {
    const t = world();
    await t.carded();
    const seen: unknown[] = [];
    const stop = t.runtime.subscribe((snapshot) => seen.push(snapshot.card));
    await t.carded();
    t.runtime.notNow(ID);
    expect([t.of("act")[0]!.args, seen]).toEqual([[ID, "decline"], [null]]);
    stop();
    await t.carded({ ...CARD, id: `treq_${"U".repeat(22)}` });
    expect(seen).toHaveLength(1);
  });

  it("is hidden while another call holds the phone, and gone after a block", async () => {
    const t = world();
    await t.carded();
    t.runtime.callSlot("ringing");
    expect(t.shown().card).toBeNull();
    t.runtime.callSlot("free");
    await t.publish({ type: "block.applied", accountId: FRIEND });
    expect(t.shown().card).toBeNull();
  });
});

describe("the yes and its requests", () => {
  it("sends one accept and hands the join the call as that reply read it", async () => {
    const t = world();
    await t.tapped();
    expect([t.of("accept")[0]!.args, t.shown()]).toMatchObject([ID, { connecting: true, answering: ID, card: null }]);
    await t.answer("accept", MINE);
    expect(t.joins.map((join) => join.call)).toEqual([MINE.call]);
    t.joins[0]!.port.joined();
    expect(t.shown()).toMatchObject({ connecting: false, answering: null });
  });

  it("repeats on its timer, and says a text that stays until Close", async () => {
    const t = world();
    await t.tapped();
    await t.fail("accept");
    await elapse(t.clock, 1_000);
    expect(t.of("accept")).toHaveLength(2);
    await t.fail("accept", new ApiError("not_found", 404));
    expect(t.shown()).toMatchObject({ text: "no_longer_open", connecting: false, answering: ID });
    t.runtime.dismiss(ID);
    expect(t.shown()).toMatchObject({ text: null, answering: null });
  });

  it("reads after a 409: still open, the card says that a call is in the way", async () => {
    const t = world();
    await t.tapped();
    await t.fail("accept", conflict());
    expect(t.of("one")[0]!.args).toBe(ID);
    await t.answer("one", CARD);
    expect(t.shown()).toMatchObject({ card: CARD, inCall: true, connecting: false });
  });

  it("gives the join's two other words to the machine", async () => {
    const t = world();
    await t.joining();
    t.joins[0]!.port.refused();
    await elapse(t.clock, 1_000);
    expect(t.joins).toHaveLength(2);
    t.joins[1]!.port.over(false);
    expect(t.shown().text).toBe("setup_failed");
  });
});

describe("requests without a limit of their own get one of 10 s", () => {
  it("Cancel on the way: the accept is waited for, then declined, and the calls' reads and End are limited too", async () => {
    const t = world();
    await t.tapped();
    t.runtime.cancel();
    expect([t.shown().answering, t.of("act"), t.of("accept")[0]!.signal!.aborted]).toEqual([null, [], false]);
    await elapse(t.clock, 10_000);
    expect([t.of("accept")[0]!.signal!.aborted, t.of("act")[0]!.args]).toEqual([true, [ID, "decline"]]);
    await t.fail("act", conflict());
    await t.answer("one", { ...CARD, status: "accepted", callId: CALL });
    await elapse(t.clock, 10_000);
    expect(t.of("get")[0]!.signal!.aborted).toBe(true);
    await elapse(t.clock, 1_000);
    await t.answer("get", MINE);
    expect(t.of("end")).toHaveLength(1);
    await elapse(t.clock, 11_000);
    expect([t.of("end")[0]!.signal!.aborted, t.of("end").length]).toEqual([true, 2]);
  });

  it("an answered request leaves no limit behind", async () => {
    const t = world();
    await t.tapped();
    await t.answer("accept", MINE);
    expect(t.of("accept")[0]!.signal!.aborted).toBe(false);
    await elapse(t.clock, 60_000);
    expect(t.of("accept")[0]!.signal!.aborted).toBe(false);
  });

  it("End goes by the controller when it holds the join, and only then", async () => {
    const t = world();
    await t.joining();
    let done!: () => void;
    t.take(new Promise<void>((resolve) => (done = resolve)));
    t.runtime.cancel();
    expect(t.of("end")).toEqual([]);
    done();
    await settle();
    await elapse(t.clock, 30_000);
    expect(t.of("end")).toEqual([]);
  });
});

it("replaces a timer that is set again under the same name, and only that one", () => {
  const clock = new FakeClock();
  const timers = createTimers(clock.setTimer);
  const ran: string[] = [];
  timers.arm("retry:A", 1_000, () => ran.push("first"));
  timers.arm("retry:B", 1_000, () => ran.push("other"));
  timers.arm("retry:A", 2_000, () => ran.push("second"));
  clock.advance(5_000);
  expect(ran).toEqual(["other", "second"]);
});

it("after close: nothing is sent, told or timed, and a late answer does nothing", async () => {
  const t = world();
  await t.tapped();
  const listener = jest.fn();
  t.runtime.subscribe(listener);
  expect(t.clock.pendingTimers()).toBeGreaterThan(0);
  t.runtime.close();
  expect(t.clock.pendingTimers()).toBe(0);
  const count = t.sent.length;
  await t.answer("accept", MINE);
  await t.carded();
  t.runtime.online();
  await elapse(t.clock, 60_000);
  expect([t.sent.length, t.joins, t.clock.pendingTimers(), listener.mock.calls.length]).toEqual([count, [], 0, 1]);
  expect(t.shown().card).toBeNull();
  expect(t.joiner.close).toHaveBeenCalledTimes(1);
});
