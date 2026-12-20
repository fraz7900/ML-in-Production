// T-028 slice 3 Opus second review probes (s3-opus-), reviewed head 3066228 (PR #94). Run from
// projects/yaarian/apps/mobile with MOBILE_DIR set to that directory's absolute path:
//   MOBILE_DIR=$PWD npx jest --roots=<dir of this file> --modulePaths=$PWD/../../node_modules --modulePaths=$PWD/node_modules -- s3-opus-probes
// Or copy it into __tests__/ and set M to "..". Expected at 3066228: P1 FAILS (F-T-028-1701), P2 passes and records
// the observed read run (F-T-028-1702: 6 GETs and 6 POSTs incl. the initial load, i.e. 4 immediate repeats, then 1 s).
const M = process.env.MOBILE_DIR ?? "..";
/* eslint-disable @typescript-eslint/no-require-imports */
const { ApiError } = require(`${M}/src/api/errors`);
const { loadedHarness, state, tick } = require(`${M}/test-support/receiptHarness`);

// P1 (F-T-028-1701): an event offer received while attached but still QUEUED behind another POST when the view
// detaches is POSTed while detached and idle (no pending write). Design of record (D-111 section "Behaviour the
// approved tests specify"): "Keep other detached offers as a refresh obligation. Start no idle detached request,
// including a POST." Expected (design): no POST for the queued offer until attach. Observed: it is POSTed.
it("P1 a queued event offer is not POSTed after the view detaches (idle detached resource)", async () => {
  const t = await loadedHarness(state(false));
  t.hold();
  const first = t.event(state(true, false)); // POST in flight
  const second = t.event(state(false, false)); // queued behind it
  await tick();
  expect(t.posts.map((p: { receipt: string }) => p.receipt)).toEqual([expect.any(String), first.receipt]);
  t.sync.dispose(); // no view; nothing pending to write
  t.posts.at(-1)!.confirm(); // the in-flight POST settles while detached
  await tick();
  await tick();
  // Design: the queued offer becomes a refresh obligation; no detached POST starts.
  expect(t.posts.map((p: { receipt: string }) => p.receipt)).not.toContain(second.receipt);
});

// P2 (author's note, F-T-028-1702): a run of read conflicts. Count the GET+POST pairs before the first backoff timer.
it("P2 a recovery read whose confirmation always conflicts: reads before the first backoff timer", async () => {
  const timers: { delay: number; run: () => void }[] = [];
  const schedule = (run: () => void, delay: number) => (timers.push({ delay, run }), () => undefined);
  const t = await loadedHarness(state(false), { schedule });
  // Every later confirmation conflicts (another session keeps confirming first).
  const conflict = () => {
    throw new ApiError("conflict", 409);
  };
  t.server.confirm = conflict;
  t.sync.resync(); // explicit refresh: GET 2
  for (let i = 0; i < 12; i += 1) {
    const pending = t.gets.filter((g: { done?: boolean }) => !g.done);
    for (const g of pending) {
      g.done = true;
      g.answer.resolve(state(false));
    }
    await tick();
    await tick();
  }
  const backoffs = timers.filter((x) => x.delay >= 1000 && x.delay <= 30_000 && x.delay !== 10_000);
  // Record the observed count (GET total includes the initial load).
  expect({ gets: t.gets.length, posts: t.posts.length, backoffs: backoffs.map((x) => x.delay) }).toEqual({
    gets: 6,
    posts: 6,
    backoffs: [1000],
  });
});
