// T-023 slice 1 fix pass 1 (tasks/T-023.fix1.md): the reviewer reproductions s1-astra/astra.test.ts (probes 1-6, 5b, 8, 9).
// Written first; they fail at 08d4877 and pass at the fix pass head. Probe 7 lives in consentSyncD040Stronger.test.ts.
// T-028 slice 3b (D-106): run on receipt-confirmed offers; only probe 8 changes (D-111).
import { loadedHarness as loaded, state, tick } from "../test-support/receiptHarness";

// Copy into apps/mobile/__tests__ in a disposable checkout. Run jest --runInBand astra.test.ts.
it("1 detached ambiguous enable and failed GET still dispatch the pending disable without spinning", async () => {
  const t = await loaded(state(false));
  t.sync.flip(true);
  t.sync.flip(false);
  t.sync.dispose();
  t.puts[0]!.answer.reject(new Error("offline"));
  await tick();
  // Bound the failure stream. A tight retry loop would otherwise never yield on immediate rejections.
  for (let i=1; i<=4 && t.gets[i]; i++) {
    t.gets[i]!.answer.reject(new Error("offline"));
    await tick();
  }
  expect(t.puts.map(p=>p.enabled)).toEqual([true,false]);
  expect(t.gets.length).toBeLessThanOrEqual(2);
});

it("2 quick flips that coalesce leave no pending intent", async () => {
  const t = await loaded(state(false));
  t.sync.flip(true);
  t.sync.flip(false);
  t.sync.flip(true);
  t.puts[0]!.answer.resolve(state(true));
  await tick();
  expect(t.puts).toHaveLength(1);
  expect(t.sync.getSnapshot().desired).toBeNull();
});

it("3 an OFF hint while refreshing OFF invalidates a captured mutual result", async () => {
  const t = await loaded(state(false));
  // Other session enabled, ON event dropped. Refresh captures mutual. Other session disables.
  const refresh=t.sync.load();
  t.event(state(false));
  t.gets[1]!.answer.resolve(state(true,true));
  await refresh;
  await tick();
  expect(t.sync.getSnapshot().view).toMatchObject({checked:false, note:null,canCall:false});
});

it("4 do not retire a newer disable against an unverified cache after a failed hint read", async () => {
  const t = await loaded(state(false));
  t.event(state(true,true));
  t.sync.flip(true);
  t.sync.flip(false);
  t.gets[1]?.answer.reject(new Error("offline"));
  await tick();
  // After recovery, a refresh confirms the other session's ON if the disable was never sent.
  if (t.puts.length===0) {
    const refresh=t.sync.load();
    t.gets[2]!.answer.resolve(state(true,true));
    await refresh;
  }
  expect(t.puts.map(p=>p.enabled)).toEqual([false]);
});

it("5 a newer accepted verification frees the pending disable even if a superseded GET hangs", async () => {
  const t = await loaded(state(false));
  t.sync.flip(true);
  t.sync.flip(false);
  t.puts[0]!.answer.reject(new Error("offline"));
  await tick();
  const refresh=t.sync.load();
  t.gets[2]!.answer.resolve(state(true,true)); // authoritative, GET 2 remains pending
  await refresh;
  await tick();
  expect(t.sync.getSnapshot().checking).toBe(false);
  expect(t.puts.map(p=>p.enabled)).toEqual([true,false]);
});

it("6 one coalesced verification for repeated identical hints during an outstanding GET", async () => {
  const t = await loaded(state(false));
  for(let i=0;i<10;i++) t.event(state(true));
  // Allow one in progress plus one follow-up.
  expect(t.gets.length).toBeLessThanOrEqual(3);
});

it("8 after recovery, old verification backoff cannot delay a new hint", async () => {
  const t=await loaded(state(false));
  t.sync.flip(true);
  t.puts[0]!.answer.reject(new Error("offline"));
  await tick();
  t.gets[1]!.answer.reject(new Error("offline"));
  await tick();
  const refresh=t.sync.load();
  t.gets[2]!.answer.resolve(state(true,true));
  await refresh;
  expect(t.sync.getSnapshot().checking).toBe(false);
  const posts=t.posts.length;
  t.event(state(false));
  await tick();
  // D-111: the new OFF offer is confirmed at once by one extra POST; no read is needed, so four GETs become three.
  expect(t.gets).toHaveLength(3);
  expect(t.posts).toHaveLength(posts+1);
  expect(t.sync.getSnapshot()).toMatchObject({server:state(false),checking:false});
});

it("5b a hung verification cannot hold a newer disable indefinitely", async () => {
  const t=await loaded(state(false));
  jest.useFakeTimers();
  try {
    t.sync.flip(true);
    t.sync.flip(false);
    t.puts[0]!.answer.reject(new Error("offline"));
    await jest.advanceTimersByTimeAsync(0);
    expect(t.gets).toHaveLength(2);
    // A generous observation window, not a required timeout constant.
    await jest.advanceTimersByTimeAsync(60000);
    expect(t.puts.map(p=>p.enabled)).toContain(false);
  } finally { jest.useRealTimers(); }
});

it("9 reattaching exposes the completed change before a second load answers", async () => {
  const t=await loaded(state(false));
  t.sync.flip(true);
  t.sync.dispose();
  t.puts[0]!.answer.resolve(state(true,true));
  await tick();
  t.sync.attach();
  expect(t.sync.getSnapshot()).toMatchObject({server:state(true,true),desired:null});
});
