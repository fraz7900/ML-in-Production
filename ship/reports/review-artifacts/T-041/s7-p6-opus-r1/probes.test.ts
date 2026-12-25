// Review of T-041 S7 P6a/P6b1: single cases on the real runtime, joiner and controller. `OPEN` marks a case that shows a finding.
import { ApiError } from "../src/api/errors";
import type { CallApi, PracticeCallApi, PracticeCallView } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import { EventBus, type BusEvent } from "../src/events/bus";
import { createAnswerJoiner } from "../src/practice/answerJoiner";
import { createAnswerRuntime, type AnswerRuntime } from "../src/practice/AnswerRuntime";
import type { PracticeApi } from "../src/practice/practiceApi";
import { CALL, ID, req } from "../test-support/askHarness";
import { CONNECTED_STATE, elapse, FakeApi, FakeClock, FakeMedia, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const CARD = req({ requester: FRIEND, recipient: ME });
const MINE = { call: { id: CALL, kind: "practice", requestId: ID, caller: FRIEND, callee: ME, language: "ur", state: "accepted",
  createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z" }, acceptedByThisSession: true } as PracticeCallView;
const offline = () => new ApiError("network", 0);

function world() {
  const clock = new FakeClock();
  const bus = new EventBus();
  const media = new FakeMedia([]);
  const sent: { op: string; answer: ReturnType<typeof deferred<unknown>> }[] = [];
  const later = <T>(op: string): Promise<T> => {
    const answer = deferred<unknown>();
    sent.push({ op, answer });
    return answer.promise as Promise<T>;
  };
  const api: PracticeApi = { create: () => later("create"), one: () => later("one"), list: () => later("list"), act: (_, a) => later(a), ownState: () => later("own") };
  const calls: PracticeCallApi = { accept: () => later("accept"), get: () => later("get"), end: () => later("end") };
  const controller = new CallController({ api: new FakeApi([], { mode: "manual", now: clock.now }) as CallApi, practiceApi: calls, selfId: ME,
    now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: () => later("block") });
  bus.subscribe((event) => controller.handleEvent(event));
  const joiner = createAnswerJoiner({ calls: controller, bus, selfId: ME, peerName: () => null, report: (slot) => runtime.callSlot(slot) });
  const runtime: AnswerRuntime = createAnswerRuntime({ api, calls, bus, selfId: ME, now: clock.now, setTimer: clock.setTimer, joiner,
    subscribeBlocks: (l) => controller.subscribeBlocks(l), readProfile: () => Promise.resolve({ handle: "x" }) } as never);
  controller.subscribe(joiner.observe);
  const of = (op: string) => sent.filter((c) => c.op === op);
  const answer = async (op: string, value: unknown) => { of(op).at(-1)!.answer.resolve(value); await settle(); };
  const fail = async (op: string, error: unknown = offline()) => { of(op).at(-1)!.answer.reject(error); await settle(); };
  const carded = async () => { bus.publish({ v: 1, eventId: "e", type: "talk.request.received", request: CARD } as unknown as BusEvent); await settle(); };
  const tapped = async () => { await carded(); runtime.yes(ID); };
  return { clock, media, of, answer, fail, carded, tapped, runtime, controller };
}

it("OPEN: an End that failed is not sent again by sign-out", async () => {
  const t = world();
  await t.tapped();
  t.runtime.cancel(); // the accept is still out
  await t.answer("accept", MINE); // mine: End
  await t.fail("end"); // no network; the machine would repeat it after 1 s
  let settled = false;
  void t.runtime.finish().then(() => (settled = true));
  await elapse(t.clock, 5_000);
  expect([t.of("end").length, settled]).toEqual([2, false]);
});

it("OPEN: a listener that throws stops the Block itself", async () => {
  const t = world();
  await t.carded();
  t.runtime.subscribe(() => { throw new Error("screen"); });
  await t.controller.blockPeer(FRIEND).catch(() => undefined);
  expect(t.of("block")).toHaveLength(1);
});

it("sign-out with a yes on its way whose reply comes after 5 s: nothing goes out", async () => {
  const t = world();
  await t.tapped();
  void t.runtime.finish();
  await elapse(t.clock, 5_000);
  t.runtime.close();
  await t.answer("accept", MINE);
  await elapse(t.clock, 60_000);
  expect([t.of("end").length, t.of("decline").length, t.media.joins.length]).toEqual([0, 0, 0]);
});

it("a room that comes after Cancel is released and its microphone never starts", async () => {
  const t = world();
  await t.tapped();
  await t.answer("accept", MINE);
  t.runtime.cancel();
  const handle = t.media.handle(CONNECTED_STATE);
  t.media.joins[0]!.resolve(handle);
  await settle();
  expect([handle.released, handle.captureBegins, t.of("end").length, t.controller.snapshot().phase]).toEqual([1, 0, 1, "idle"]);
});

it("an End while the machine's leaving runs beside a next yes: each request its own", async () => {
  const t = world();
  await t.tapped();
  t.runtime.cancel();
  expect(t.runtime.snapshot()).toMatchObject({ connecting: false, card: null, text: null });
  await t.answer("accept", MINE);
  await t.answer("end", MINE);
  await elapse(t.clock, 60_000);
  expect([t.of("accept").length, t.of("end").length, t.of("decline").length]).toEqual([1, 1, 0]);
});
