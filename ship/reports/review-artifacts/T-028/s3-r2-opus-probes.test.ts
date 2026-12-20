// T-028 slice 3 round-2 Opus delta review probes (s3-r2-opus-), reviewed heads 6e0d8ab (#95) and 682c50f (#94). Run from
// projects/yaarian/apps/mobile with MOBILE_DIR set to that directory's absolute path:
//   MOBILE_DIR=$PWD npx jest --roots=<dir of this file> --modulePaths=$PWD/../../node_modules --modulePaths=$PWD/node_modules -- s3-r2-opus-probes
// Q1-Q3 check the F-T-028-1701 fix on paths its own tests do not cover. Q4 and Q5 record what a detached resource with a
// waiting enable does when foreign offers are unresolved: Q4 through the new release path, Q5 through the pre-existing
// "event arrives while detached" path, to classify the behaviour (same counts => not introduced by the fix).
const M = process.env.MOBILE_DIR ?? "..";
/* eslint-disable @typescript-eslint/no-require-imports */
const { loadedHarness, state, tick } = require(`${M}/test-support/receiptHarness`);

const ticks = async (n = 4) => {
  for (let i = 0; i < n; i += 1) await tick();
};

it("Q1 a read queued behind a foreign POST when the view detaches is not POSTed; one read is owed on attach", async () => {
  const t = await loadedHarness(state(false));
  t.hold();
  t.event(state(true, false)); // POST in flight
  await tick();
  const loading = t.sync.load(); // GET 2
  t.gets[1].answer.resolve(state(true, false));
  await tick(); // its read job queues behind the event POST
  const readReceipt = t.posts.length; // nothing new yet
  t.sync.dispose();
  t.posts.at(-1).confirm();
  await ticks();
  await loading.catch(() => undefined);
  expect(t.posts).toHaveLength(readReceipt); // the queued read was never POSTed
  expect(t.gets).toHaveLength(2);
  t.release();
  t.sync.attach();
  await ticks();
  expect(t.gets).toHaveLength(3); // one owed read on attach
  expect(t.posts).toHaveLength(readReceipt); // no POST before that read answers
  t.gets[2].answer.resolve(state(true, false));
  await ticks();
  expect(t.sync.getSnapshot()).toMatchObject({ server: state(true, false), checking: false });
});

it("Q2 with two views, one detaching releases nothing: the queued offer is still confirmed", async () => {
  const t = await loadedHarness(state(false));
  t.sync.attach(); // the first counted view (the harness never attached)
  t.sync.attach(); // a second view
  t.hold();
  t.event(state(true, false));
  const second = t.event(state(false, false));
  await tick();
  t.sync.dispose(); // one view remains
  t.posts.at(-1).confirm();
  await ticks();
  expect(t.posts.map((post: { receipt: string }) => post.receipt)).toContain(second.receipt);
  expect(t.gets).toHaveLength(1);
});

it("Q3 after release, re-attaching before the in-flight POST settles converges on the server state", async () => {
  const t = await loadedHarness(state(false));
  t.hold();
  t.event(state(true, false));
  t.event(state(false, false));
  await tick();
  t.sync.dispose();
  t.sync.attach();
  await tick();
  t.release();
  await ticks(4);
  const answered = new Set<unknown>([t.gets[0]]);
  for (let round = 0; round < 6; round += 1) {
    for (const get of t.gets.filter((item: unknown) => !answered.has(item))) {
      answered.add(get);
      get.answer.resolve(state(false, false));
    }
    await ticks(2);
  }
  console.log(JSON.stringify({ q3: { gets: t.gets.length, posts: t.posts.length } }));
  expect(t.gets.length).toBeLessThanOrEqual(3); // bounded: no read loop after re-attach
  expect(t.sync.getSnapshot()).toMatchObject({ server: state(false, false), checking: false });
});

async function waitingEnable(detachFirst: boolean) {
  const timers: number[] = [];
  const t = await loadedHarness(state(false), { schedule: (_run: () => void, delay: number) => (timers.push(delay), () => undefined) });
  t.hold();
  t.event(state(false, true)); // a foreign offer: its POST is in flight and stays held
  await tick();
  t.sync.flip(true); // an enable waits while a foreign offer is unresolved
  await tick();
  if (detachFirst) {
    t.event(state(false, false)); // queued behind the held POST
    await tick();
    t.sync.dispose(); // released by the fix
  } else {
    t.sync.dispose();
    t.event(state(false, false)); // arrives while detached (pre-existing path)
  }
  for (let round = 0; round < 10; round += 1) {
    for (const get of t.gets.slice(1)) get.answer.resolve(state(false, false));
    await ticks(2);
  }
  return { gets: t.gets.length, posts: t.posts.length, puts: t.puts.length, backoffs: timers.filter((d) => d !== 10_000) };
}

it("Q4/Q5 a detached resource with a waiting enable: GETs through the release path equal the pre-existing path", async () => {
  const released = await waitingEnable(true);
  const arrivedDetached = await waitingEnable(false);
  console.log(JSON.stringify({ released, arrivedDetached })); // recorded in s3-r2-opus-probe-results.txt
  expect(released).toEqual(arrivedDetached);
});
