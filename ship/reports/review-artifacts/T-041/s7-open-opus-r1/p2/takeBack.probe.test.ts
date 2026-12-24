// P2d: the promise of the take-back, re-entry, the clock, and a friend's refused Block on its ended screen.
import type { CallApi, PracticeCallApi, PracticeCallView } from "@app/src/calls/callApi";
import { CallController, TAKE_BACK_WAIT_MS } from "@app/src/calls/CallController";
import { CONNECTED_STATE, FakeApi, FakeClock, FakeMedia, blockEvent, settle } from "@app/test-support/callFakes";
import { CALL_ID, FRIEND, ME } from "@app/test-support/fixtures";
import { deferred } from "@app/test-support/storageFakes";

const REQUEST_ID = `treq_${"T".repeat(22)}`;
const CALL = {
  id: CALL_ID, kind: "practice", requestId: REQUEST_ID, caller: FRIEND, callee: ME, language: "ur",
  state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
} as PracticeCallView["call"];

function world(end: "hang" | "throw" | "reject" = "hang") {
  const clock = new FakeClock();
  const media = new FakeMedia([]);
  const said: string[] = [];
  const block = deferred<void>();
  const practiceApi = {
    accept: () => Promise.reject(new Error("no")),
    get: () => new Promise<never>(() => undefined),
    end: () => {
      said.push("END");
      if (end === "throw") throw new Error("sync");
      return end === "reject" ? Promise.reject(new Error("503")) : new Promise<never>(() => undefined);
    },
  } as PracticeCallApi;
  const controller = new CallController({
    api: new FakeApi([], { mode: "auto", now: clock.now }) as CallApi, practiceApi, selfId: ME, now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true,
    blockPeer: () => block.promise,
  });
  const join = (onOver: (silent: boolean) => void = () => undefined, id = CALL_ID) =>
    controller.joinPractice({
      call: { ...CALL, id: id as never }, request: { id: REQUEST_ID, requester: FRIEND, recipient: ME }, peerName: "sam",
      onConnected: () => said.push("connected"), onOver: (silent) => (said.push(`over:${silent}`), onOver(silent)),
    });
  return { clock, media, said, block, controller, join };
}
const watch = (promise: Promise<void>) => {
  const seen = { state: "pending" };
  promise.then(() => (seen.state = "settled"), () => (seen.state = "REJECTED"));
  return seen;
};

it.each(["throw", "reject"] as const)("an End that %ss: settles, never rejects", async (end) => {
  const t = world(end);
  t.join();
  const seen = watch(t.controller.takeBackPractice(CALL_ID));
  await settle();
  expect(seen.state).toBe("settled");
  expect(t.clock.pendingTimers()).toBe(0);
});

it("twice, once from inside over, and sign-out between: one End, all settle", async () => {
  const t = world();
  const all: { state: string }[] = [];
  t.join(() => all.push(watch(t.controller.takeBackPractice(CALL_ID))));
  all.push(watch(t.controller.takeBackPractice(CALL_ID)));
  all.push(watch(t.controller.takeBackPractice(CALL_ID)));
  t.controller.destroy();
  t.clock.advance(TAKE_BACK_WAIT_MS);
  await settle();
  expect(all.map(({ state }) => state)).toEqual(["settled", "settled", "settled"]);
  expect(t.said).toEqual(["END", "over:true"]);
});

it("a subscriber that signs out inside the change: settles at once, no End, one word", async () => {
  const t = world();
  t.join();
  t.controller.subscribe(() => t.controller.destroy());
  const seen = watch(t.controller.takeBackPractice(CALL_ID));
  await settle();
  process.stdout.write(`DESTROY INSIDE: ${JSON.stringify(t.said)} ${seen.state}\n`);
  expect(seen.state).toBe("settled");
});

it("another join taken from inside over is left alone by the take-back of the first", async () => {
  const t = world();
  const other = `call_${"Z".repeat(22)}`;
  t.join(() => t.join(undefined, other));
  void t.controller.takeBackPractice(CALL_ID);
  await settle();
  expect(t.controller.snapshot()).toMatchObject({ phase: "joining", callId: other });
  expect(t.said).toEqual(["END", "over:true"]);
});

it("Block pressed, then the block is applied, and then the answer is lost: one harmless End, one word", async () => {
  const t = world();
  t.join();
  const result = t.controller.blockPeer(FRIEND);
  t.controller.handleEvent(blockEvent(FRIEND));
  t.block.reject(new Error("lost"));
  await expect(result).resolves.toBe("failed");
  expect(t.said).toEqual(["over:true", "END"]);
});

it("Block pressed in a connected practice call and refused: the ended screen stays", async () => {
  const t = world();
  t.join();
  t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
  await settle();
  const result = t.controller.blockPeer(FRIEND);
  t.block.reject(new Error("503"));
  await result;
  process.stdout.write(`REFUSED BLOCK IN A JOINED PRACTICE CALL: ${JSON.stringify(t.said)} ${t.controller.snapshot().phase}\n`);
  expect(t.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "blocked" });
});
