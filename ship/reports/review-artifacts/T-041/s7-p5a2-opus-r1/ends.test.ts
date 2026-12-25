// Review of T-041 S7 P6c: what F-T-041-2394 does with an End whose three tries have all failed.
// A name that begins with OPEN is a case that the code at a4797c88 does not hold.
import { ApiError } from "../src/api/errors";
import type { CallApi, PracticeCallApi, PracticeCallView } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import { EventBus, type BusEvent } from "../src/events/bus";
import { createAnswerJoiner } from "../src/practice/answerJoiner";
import { createAnswerRuntime, type AnswerRuntime } from "../src/practice/AnswerRuntime";
import type { PracticeApi } from "../src/practice/practiceApi";
import { CALL, ID, req } from "../test-support/askHarness";
import { elapse, FakeApi, FakeClock, FakeMedia, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";

const CARD = req({ requester: FRIEND, recipient: ME });
const MINE = { call: { id: CALL, kind: "practice", requestId: ID, caller: FRIEND, callee: ME, language: "ur", state: "accepted",
  createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z" }, acceptedByThisSession: true } as unknown as PracticeCallView;

/** A yes taken, Cancel, and no End ever gets an answer. `ends` counts them. */
async function givenUp() {
  const clock = new FakeClock();
  const bus = new EventBus();
  let ends = 0;
  const never = <T>(): Promise<T> => new Promise<T>(() => undefined);
  const lost = <T>(): Promise<T> => Promise.reject(new ApiError("network", 0));
  const api = { create: never, one: never, list: never, act: never, ownState: never } as unknown as PracticeApi;
  const calls = { accept: () => Promise.resolve(MINE), get: never, end: () => ((ends += 1), lost()) } as unknown as PracticeCallApi;
  const controller = new CallController({ api: new FakeApi([], { mode: "manual", now: clock.now }) as CallApi, practiceApi: calls, selfId: ME,
    now: clock.now, setTimer: clock.setTimer, media: new FakeMedia([]), acceptEnabled: true, blockPeer: never });
  bus.subscribe((event) => controller.handleEvent(event));
  const joiner = createAnswerJoiner({ calls: controller, bus, selfId: ME, peerName: () => null, report: (slot) => runtime.callSlot(slot) });
  const runtime: AnswerRuntime = createAnswerRuntime({ api, calls, bus, selfId: ME, now: clock.now, setTimer: clock.setTimer, joiner,
    subscribeBlocks: (l) => controller.subscribeBlocks(l), readProfile: () => Promise.resolve({ handle: "x" }) });
  bus.publish({ v: 1, eventId: "e", type: "talk.request.received", request: CARD } as unknown as BusEvent);
  await settle();
  runtime.yes(ID);
  runtime.cancel(); // the accept is on its way: its End is the runtime's own
  await settle();
  await elapse(clock, 20_000);
  return { bus, runtime, count: () => ends };
}

it("OPEN: after three tries without an answer, sign-out sends the End once more, not twice", async () => {
  const t = await givenUp();
  const before = t.count();
  await t.runtime.finish();
  process.stdout.write(`Ends before sign-out ${before}, at sign-out ${t.count() - before}\n`);
  expect([before, t.count() - before]).toEqual([3, 1]);
});

it("OPEN: a call the server has reported as ended long ago is not ended again at sign-out", async () => {
  const t = await givenUp();
  t.bus.publish({ v: 1, eventId: "e", type: "call.ended", callId: CALL, reason: "ended" } as unknown as BusEvent);
  const before = t.count();
  await t.runtime.finish();
  expect(t.count() - before).toBe(0);
});
