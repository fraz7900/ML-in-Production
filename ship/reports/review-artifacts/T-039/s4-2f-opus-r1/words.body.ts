
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";

const boxSays = (phone: World["a"]) => safetyOutboxFor(phone.scope)!.getSnapshot().map((person) => person.requests.map((request) => request.kind));

test("1521: a Block that failed after Close: do the sentence and the red box agree?", async () => {
  const w = await world();
  await connect(w);
  w.b.api.block = () => new Promise((_resolve, reject) => setTimeout(() => reject(new ApiError("network", 0)), 2_000));
  void w.b.block()(A);
  w.b.close();
  await wait(6);
  // The box: "We don't know if this person is blocked. Try again."
  expect([w.b.words().includes(BLOCK_MISSED_TEXT), boxSays(w.b)]).toEqual([true, []]);
});

test("1521: the 30 s are over and the request is still on its way: 'did not arrive' is said, and then it arrives", async () => {
  const w = await world();
  await connect(w);
  w.b.api.block = () => new Promise((_resolve, reject) => setTimeout(() => reject(new ApiError("network", 0)), 30_000));
  void w.b.block()(A);
  w.b.close();
  await wait(34);
  const said = w.b.words();
  mockSockets.get(B)!({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId: A } as never);
  await settle();
  expect([said.includes(BLOCK_MISSED_TEXT), w.b.words()]).toEqual([false, [REFUSED_TEXT]]);
});

test("1522: the cable is out after a Block: does the screen say so?", async () => {
  const w = await world();
  await connect(w);
  w.b.api.consent = async () => {
    throw new ApiError("network", 0);
  };
  w.b.api.block = async () => {
    throw new ApiError("network", 0);
  };
  await w.b.block()(A);
  w.b.close();
  await wait(60);
  // What can be tapped while this sentence stands there: nothing (the call screen with Block is closed, the box is empty).
  expect([w.b.button(), boxSays(w.b), w.b.overlay()]).toEqual([undefined, [], undefined]);
  expect(w.b.words()).toEqual([STILL_CHECKING_TEXT]);
});

test("1523: after a Block that did not arrive, the other phone is still in the call; Call again from here", async () => {
  const w = await world();
  await connect(w);
  w.b.api.block = async () => {
    throw new ApiError("network", 0);
  };
  await w.b.block()(A);
  w.b.close();
  await wait(5);
  const other = w.a.runtime.controller.snapshot().phase;
  const microphone = w.a.mic.tracks[0]!.live;
  const state = (w.call() as { state: string }).state;
  console.info("the other phone:", other, "its microphone:", microphone, "the call on the server:", state, "B offers:", w.b.button());
  expect([other, microphone, state]).toEqual(["ended", false, "ended"]);
});

test("a Report that was sent is no Block", async () => {
  const w = await world();
  safetyOutboxFor(w.a.scope)!.sent({ kind: "report", report: { targetAccountId: B, context: "call", category: "other" } } as never);
  await settle();
  expect([w.a.words(), w.a.button()]).toEqual([[READY_TEXT], "Call"]);
});
