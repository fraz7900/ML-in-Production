// Review of T-041 S7 P6a: tests that are green on the code and red with a fault the slices' own tests do not notice.
import { ApiError } from "../src/api/errors";
import type { CallApi, PracticeCallApi, PracticeCallView } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import { EventBus, type BusEvent } from "../src/events/bus";
import { createAnswerJoiner } from "../src/practice/answerJoiner";
import { createAnswerRuntime, type AnswerRuntime } from "../src/practice/AnswerRuntime";
import type { PracticeApi } from "../src/practice/practiceApi";
import { CALL, ID, req } from "../test-support/askHarness";
import { elapse, FakeApi, FakeClock, FakeMedia, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const OTHER = `acct_${"9".repeat(22)}` as typeof FRIEND;
const ID2 = `treq_${"U".repeat(22)}`;
const CALL2 = `call_${"D".repeat(22)}`;
const CARD = req({ requester: FRIEND, recipient: ME });
const CARD2 = { ...CARD, id: ID2, requester: OTHER, createdAt: "2026-12-16T12:00:30.000Z" };
const mine = (id: string, requestId: string, caller: string) => ({ call: { id, kind: "practice", requestId, caller, callee: ME, language: "ur",
  state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z" }, acceptedByThisSession: true }) as unknown as PracticeCallView;
const MINE = mine(CALL, ID, FRIEND);
const MINE2 = mine(CALL2, ID2, OTHER);
const offline = () => new ApiError("network", 0);

function world() {
  const clock = new FakeClock();
  const bus = new EventBus();
  const media = new FakeMedia([]);
  const sent: { op: string; id: string; signal?: AbortSignal | undefined; answer: ReturnType<typeof deferred<unknown>> }[] = [];
  const later = <T>(op: string, id = "", signal?: AbortSignal): Promise<T> => {
    const answer = deferred<unknown>();
    sent.push({ op, id, signal, answer });
    return answer.promise as Promise<T>;
  };
  const api: PracticeApi = { create: () => later("create"), one: (id) => later("one", id), list: () => later("list"), act: (id, a) => later(a, id), ownState: () => later("own"), setRequests: () => later("own") };
  const calls: PracticeCallApi = { accept: (id, s) => later("accept", id, s), get: (id, s) => later("get", id, s), end: (id, s) => later("end", id, s) };
  const controller = new CallController({ api: new FakeApi([], { mode: "manual", now: clock.now }) as CallApi, practiceApi: calls, selfId: ME,
    now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: () => later("block") });
  bus.subscribe((event) => controller.handleEvent(event));
  const joiner = createAnswerJoiner({ calls: controller, bus, selfId: ME, peerName: () => null, report: (slot) => runtime.callSlot(slot) });
  const runtime: AnswerRuntime = createAnswerRuntime({ api, calls, bus, selfId: ME, now: clock.now, setTimer: clock.setTimer, joiner,
    subscribeBlocks: (l) => controller.subscribeBlocks(l), readProfile: () => Promise.resolve({ handle: "x" }) });
  controller.subscribe(joiner.observe);
  const of = (op: string) => sent.filter((c) => c.op === op);
  const say = async (op: string, nth: number, value: unknown) => {
    const { answer } = of(op)[nth]!;
    if (value instanceof ApiError) answer.reject(value); else answer.resolve(value);
    await settle();
  };
  const card = async (request: object) => { bus.publish({ v: 1, eventId: "e", type: "talk.request.received", request } as unknown as BusEvent); await settle(); };
  const tapped = async () => { await card(CARD); await card(CARD2); runtime.yes(ID); };
  return { clock, media, of, say, card, tapped, runtime, controller };
}

it("a2-never-silent: my own End call while connecting shows no text", async () => {
  const t = world();
  await t.tapped();
  await t.say("accept", 0, MINE);
  t.controller.hangUp(t.controller.snapshot().gen, CALL);
  await settle();
  expect([t.runtime.snapshot().text, t.of("end").length]).toEqual([null, 1]);
});

it("a2-ended-still-owed: a call already ended here is not ended again by sign-out", async () => {
  const t = world();
  await t.tapped();
  t.controller.handleEvent(ringing(incoming(t.clock)) as never);
  await t.say("accept", 0, MINE);
  await elapse(t.clock, 10_000);
  await t.say("end", 0, MINE);
  void t.runtime.finish();
  await settle();
  expect(t.of("end")).toHaveLength(1);
});

it("a2-finish-does-not-wait-for-end: sign-out waits for an End that is on its way", async () => {
  const t = world();
  await t.tapped();
  t.runtime.cancel();
  await t.say("accept", 0, MINE);
  let settled = false;
  void t.runtime.finish().then(() => (settled = true));
  await settle();
  expect(settled).toBe(false);
  await t.say("end", 0, MINE);
  expect(settled).toBe(true);
});

it("a2-stop-takes-any-call: the End of a call left behind does not take back the join of the next one", async () => {
  const t = world();
  await t.tapped();
  t.runtime.cancel();
  t.runtime.yes(ID2);
  await t.say("accept", 1, MINE2);
  await t.say("accept", 0, MINE);
  expect([t.of("end").map((c) => c.id), t.controller.snapshot()]).toMatchObject([[CALL], { phase: "joining", callId: CALL2 }]);
});

it("a1-failed-list-is-empty: a list that fails takes no card away", async () => {
  const t = world();
  await t.card(CARD);
  await elapse(t.clock, 1_000);
  t.runtime.foreground();
  await t.say("list", 1, offline());
  expect(t.runtime.snapshot().card?.id).toBe(ID);
});

it("a1-read-failure-untold: the read after a 409 is repeated when it fails", async () => {
  const t = world();
  await t.tapped();
  await t.say("accept", 0, new ApiError("conflict", 409));
  await t.say("one", 0, offline());
  await elapse(t.clock, 1_000);
  expect(t.of("one")).toHaveLength(2);
});

it("a1-limit-aborts-a-left-yes: after Cancel the repeated accept is not broken off by the yes's own limit, and a late yes is ended", async () => {
  const t = world();
  await t.tapped();
  await t.say("accept", 0, offline());
  await elapse(t.clock, 1_000);
  t.runtime.cancel();
  await elapse(t.clock, 9_000);
  expect(t.of("accept")[1]!.signal!.aborted).toBe(false);
  await t.say("accept", 1, MINE);
  expect(t.of("end").map((c) => c.id)).toEqual([CALL]);
});

it("a1-timer-without-request: two clean-ups in their pauses are both repeated", async () => {
  const t = world();
  await t.tapped();
  t.runtime.cancel();
  t.runtime.yes(ID2);
  t.runtime.cancel();
  await t.say("accept", 0, offline());
  await t.say("accept", 1, offline());
  await t.say("decline", 0, offline());
  await t.say("decline", 1, offline());
  await elapse(t.clock, 1_000);
  expect(t.of("decline").map((c) => c.id)).toEqual([ID, ID2, ID, ID2]);
});

it("a1-close-shows-on: nothing of a yes is left in the snapshot after close", async () => {
  const t = world();
  await t.tapped();
  t.runtime.close();
  expect(t.runtime.snapshot()).toMatchObject({ connecting: false, answering: null, card: null });
});
