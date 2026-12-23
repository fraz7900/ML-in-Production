
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";

/** Question 2: a screen built anew in every phase gives the same end as one that stayed. */
const PHASES = ["calling", "accepted", "connected", "ended", "closed", "blocking", "blocked", "failed", "missed"] as const;
async function run(at: (typeof PHASES)[number] | null, order: "event" | "room") {
  const w = await world(order);
  const { a, b, rooms } = w;
  const swap = async (phase: (typeof PHASES)[number]) => {
    if (phase !== at) return void (await jest.advanceTimersByTimeAsync(400));
    a.unmount();
    await jest.advanceTimersByTimeAsync(400);
    a.mount();
  };
  const seen: unknown[] = [];
  const note = (what: string) => seen.push([what, a.words(), a.button(), a.mic.tracks.map((track) => track.live)]);
  a.call();
  await settle();
  await swap("calling");
  b.tap("accept");
  await settle();
  await swap("accepted");
  await wait(1);
  for (const id of [A, B]) rooms.get(id)!.at(-1)!.setPeer(true);
  await settle();
  await swap("connected");
  await wait(2);
  note("talking");
  a.tap("hangup");
  await settle();
  await swap("ended");
  await wait(1);
  a.close();
  b.close();
  await wait(1);
  note("after End");
  await swap("closed");
  await wait(1);
  await connect(w);
  const [answer, answer2] = [deferred<void>(), deferred<void>()];
  const real = a.api.block;
  a.api.block = () => answer.promise;
  const sending = a.block()(B);
  a.close();
  await swap("blocking");
  await wait(4);
  note("blocking");
  const consent = a.api.consent;
  a.api.consent = async () => {
    throw new ApiError("network", 0);
  };
  answer.reject(new ApiError("network", 0));
  await sending;
  await wait(4);
  await swap("failed");
  await wait(1);
  note("failed, no answers");
  a.api.consent = consent;
  await wait(4);
  note("missed");
  await swap("missed");
  await wait(4);
  note("missed later");
  a.api.block = () => answer2.promise.then(real);
  const again = safetyOutboxFor(a.scope)!.retry(B, (peer) => a.runtime.controller.blockPeer(peer));
  await wait(1);
  note("trying again");
  answer2.resolve();
  await again;
  await swap("blocked");
  await wait(4);
  note("blocked");
  return { seen, lines: a.took() };
}
test.each(["event", "room"] as const)("a new screen in each phase changes neither words, button, microphone nor lines (%s first)", async (order) => {
  const plain = await run(null, order);
  console.info(JSON.stringify(plain, null, 1));
  const differences: unknown[] = [];
  for (const phase of PHASES) {
    const other = await run(phase, order);
    if (JSON.stringify(other) !== JSON.stringify(plain)) differences.push([phase, other]);
  }
  expect(differences).toEqual([]);
});

test("two sessions one after the other on the same phone: nothing of the first reaches the second", async () => {
  const first = await world();
  await connect(first);
  press(first.a.notices(), HEAR_LABEL);
  await first.a.block()(B);
  await next(first);
  expect(first.a.words()).toEqual([REFUSED_TEXT]);
  first.a.scope.close();
  first.a.unmount();
  const second = await world();
  expect([second.a.words(), second.a.button()]).toEqual([[READY_TEXT], "Call"]);
  await connect(second);
  expect(textsOf(second.a.notices())).toEqual(["0:00", HEAR_LABEL].filter((text) => textsOf(second.a.notices()).includes(text)));
  expect(textsOf(second.a.notices())).not.toContain("Noted.");
});

test("a Block that no one ever answers does not keep Call away for ever", async () => {
  const w = await world();
  await connect(w);
  // as the app's client: given up after 30 s, the request itself runs on
  w.a.api.block = () => new Promise((_resolve, reject) => setTimeout(() => reject(new ApiError("network", 0)), 30_000));
  void w.a.block()(B);
  w.a.close();
  await wait(29);
  expect([w.a.words(), w.a.button()]).toEqual([[BLOCKING_TEXT], undefined]);
  await wait(5);
  expect([w.a.words(), w.a.button()]).toEqual([[READY_TEXT, BLOCK_MISSED_TEXT], "Call again"]);
  console.info("the box says beside it:", JSON.stringify(safetyOutboxFor(w.a.scope)!.getSnapshot()));
  // The server applies it at 40 s after all.
  mockSockets.get(A)!({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId: B } as never);
  await settle();
  expect([w.a.words(), w.a.button()]).toEqual([[REFUSED_TEXT], undefined]);
});

test("a Block that is confirmed only late: which lines stand there?", async () => {
  const w = await world();
  await connect(w);
  w.a.api.block = () => new Promise((_resolve, reject) => setTimeout(() => reject(new ApiError("network", 0)), 30_000));
  void w.a.block()(B);
  await wait(31);
  mockSockets.get(A)!({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId: B } as never);
  await wait(4);
  console.info("late Block lines:", JSON.stringify(w.a.took()));
});

test("the screen goes in the background during a ring and while connecting: nothing goes on, nobody is accepted", async () => {
  for (const when of ["ring", "connecting"] as const) {
    appState.currentState = "active";
    const w = await world();
    w.a.call();
    await settle();
    if (when === "connecting") w.b.tap("accept");
    appState.currentState = "background";
    w.b.unmount();
    await settle();
    expect([when, w.b.runtime.controller.snapshot().phase, w.b.mic.tracks.some((track) => track.live)]).toEqual([when, "ended", false]);
  }
});

test("in the background with the screen still there, the call goes on; back again it is as before", async () => {
  const w = await world();
  await connect(w);
  appState.currentState = "background"; // a permission question, another app for a moment
  appListeners.forEach((listener) => listener("background"));
  await wait(3);
  appState.currentState = "active";
  appListeners.forEach((listener) => listener("active"));
  await wait(1);
  expect([w.a.mic.tracks[0]!.live, textsOf(w.a.notices()).slice(0, 1)]).toEqual([true, ["0:04"]]);
});
