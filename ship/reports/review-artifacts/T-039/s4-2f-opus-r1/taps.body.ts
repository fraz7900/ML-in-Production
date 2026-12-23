
/** Question 1: does a tap always reach the app's own controller first, whatever breaks in the watching? */
const breakAll = (phone: World["a"]) => {
  phone.broken.writer = true;
  phone.panel().subscribe(() => {
    throw new Error("a listener");
  });
  phone.api.consent = () => {
    throw new Error("a consent read that throws at once");
  };
};

test.each(["a", "b"] as const)("everything in the watching broken: Accept, End and Block on %s", async (side) => {
  const w = await world();
  breakAll(w.a);
  breakAll(w.b);
  const me = w[side];
  const start = () => w.a.runtime.controller.start(FRIENDSHIP, B); // Call needs a yes, which is broken here
  start();
  await settle();
  w.b.tap("accept");
  await wait(1);
  for (const id of [A, B]) w.rooms.get(id)!.at(-1)!.setPeer(true);
  await wait(6);
  expect([w.a.mic.tracks[0]!.live, w.b.mic.tracks[0]!.live]).toEqual([true, true]);
  me.tap("hangup");
  expect(me.mic.tracks[0]!.live).toBe(false);
  await wait(1);
  expect([w.a.mic.tracks[0]!.live, w.b.mic.tracks[0]!.live]).toEqual([false, false]);
  w.a.close();
  w.b.close();
  start();
  await settle();
  w.b.tap("accept");
  await wait(1);
  for (const id of [A, B]) w.rooms.get(id)!.at(-1)!.setPeer(true);
  await wait(1);
  const sent = jest.spyOn(me.api, "block");
  const answer = me.block()(side === "a" ? B : A);
  expect([me.mic.tracks[1]!.live, sent.mock.calls.length]).toEqual([false, 1]);
  expect(await answer).toBe("ok");
});

test.each(["decline", "cancel"] as const)("everything in the watching broken: %s", async (key) => {
  const w = await world();
  breakAll(w.a);
  breakAll(w.b);
  w.a.runtime.controller.start(FRIENDSHIP, B);
  await settle();
  (key === "decline" ? w.b : w.a).tap(key);
  await settle();
  expect([w.a.runtime.controller.snapshot().phase, w.b.runtime.controller.snapshot().phase]).toEqual(["ended", "ended"]);
});

test("a second listener is still told when an earlier one throws", async () => {
  const { a } = await world();
  const told = jest.fn();
  a.panel().subscribe(() => {
    throw new Error("a listener");
  });
  a.panel().subscribe(told);
  a.call();
  await settle();
  expect(told).toHaveBeenCalled();
});

test("sign-out in a live call: microphone off, no tap line, nothing asked afterwards", async () => {
  const w = await world();
  await connect(w);
  w.a.took();
  const reads = jest.spyOn(w.a.api, "consent");
  void w.a.scope.drain();
  expect(w.a.mic.tracks[0]!.live).toBe(false);
  await wait(1);
  w.a.unmount();
  reads.mockClear();
  await wait(40);
  expect([w.a.took().filter((line) => line.startsWith("tap")), reads.mock.calls.length]).toEqual([[], 0]);
});
