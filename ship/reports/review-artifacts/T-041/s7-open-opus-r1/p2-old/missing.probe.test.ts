// Tests for the faults that the slices' own tests do not notice. All green at a6dbe3f0; each is red with the fault in its name.
import type { CallApi, PracticeCallApi, PracticeCallView } from "@app/src/calls/callApi";
import { CallController, PRACTICE_JOIN_LIMIT_MS, type PracticeJoin } from "@app/src/calls/CallController";
import { CALL_B, CONNECTED_STATE, FakeApi, FakeClock, FakeMedia, endedEvent, incoming, ringing, settle } from "@app/test-support/callFakes";
import { CALL_ID, FRIEND, ME } from "@app/test-support/fixtures";
import { deferred } from "@app/test-support/storageFakes";

const REQUEST_ID = `treq_${"T".repeat(22)}`;
const CALL = {
  id: CALL_ID, kind: "practice", requestId: REQUEST_ID, caller: FRIEND, callee: ME, language: "ur",
  state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
} as PracticeCallView["call"];

function world(withPractice = true) {
  const clock = new FakeClock();
  const log: string[] = [];
  const media = new FakeMedia(log);
  const reads: ReturnType<typeof deferred<PracticeCallView>>[] = [];
  const practiceApi = {
    accept: () => Promise.reject(new Error("no")),
    get: () => {
      const wait = deferred<PracticeCallView>();
      reads.push(wait);
      return wait.promise;
    },
    end: () => new Promise<never>(() => undefined),
  } as PracticeCallApi;
  const controller = new CallController({
    api: new FakeApi(log, { mode: "auto", now: clock.now }) as CallApi, ...(withPractice ? { practiceApi } : {}),
    selfId: ME, now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: () => Promise.resolve(),
  });
  const said: string[] = [];
  const join = (changes: Partial<PracticeJoin> = {}) =>
    controller.joinPractice({
      call: CALL, request: { id: REQUEST_ID, requester: FRIEND, recipient: ME }, peerName: "sam",
      onConnected: () => said.push("connected"), onOver: (blocked) => said.push(`over:${blocked}`), ...changes,
    });
  return { clock, media, reads, controller, said, join };
}

it("p-read-accepted-ends: a read that says accepted changes nothing, neither while joining nor in the call", async () => {
  const t = world();
  t.join();
  t.controller.refresh();
  t.reads[0]!.resolve({ call: CALL, acceptedByThisSession: undefined });
  await settle();
  expect(t.controller.snapshot().phase).toBe("joining");
  t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
  await settle();
  t.controller.refresh();
  t.reads[1]!.resolve({ call: CALL, acceptedByThisSession: undefined });
  await settle();
  expect(t.controller.snapshot().phase).toBe("active");
  expect(t.said).toEqual(["connected"]);
});

it.each([-3_600_000, 3_600_000])("p-limit-from-the-call: a phone clock wrong by %d ms changes nothing about the 20 s", async (wrong) => {
  const t = world();
  t.clock.skip(wrong);
  t.join();
  t.clock.advance(PRACTICE_JOIN_LIMIT_MS - 1);
  expect(t.controller.snapshot().phase).toBe("joining");
  t.clock.advance(1);
  expect(t.said).toEqual(["over:false"]);
});

it("p-after-destroy: after sign-out nothing is joined and nothing is said", () => {
  const t = world();
  t.controller.destroy();
  expect(t.join()).toBe(false);
  expect(t.media.joins).toHaveLength(0);
  expect(t.said).toEqual([]);
});

it("p-without-adapter: false without the practice adapter", () => {
  const t = world(false);
  expect(t.join()).toBe(false);
  expect(t.media.joins).toHaveLength(0);
});

it("p-ended-word-blocked: a call read as ended is not a block", () => {
  const t = world();
  expect(t.join({ call: { ...CALL, state: "ended" } })).toBe(false);
  expect(t.said).toEqual(["over:false"]);
});

it("p-no-deadline-check-first: a ring whose time is over does not hold the slot, also if its timer is late", () => {
  const t = world();
  t.controller.handleEvent(ringing(incoming(t.clock, { id: CALL_B as never })));
  t.clock.skip(60_000);
  expect(t.join()).toBe(true);
});

it("n-logs-the-name, n-logs-the-word: nothing is logged from the join to the end", async () => {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => jest.spyOn(console, method));
  const t = world();
  t.join();
  t.controller.handleEvent(endedEvent());
  t.join();
  t.clock.advance(PRACTICE_JOIN_LIMIT_MS);
  await settle();
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
});
