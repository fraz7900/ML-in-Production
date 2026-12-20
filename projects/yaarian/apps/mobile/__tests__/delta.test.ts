// T-023 slice 1 round 2 (F-T-023-3, -5, -101: the tests D-053 made mandatory): the Astra delta probes
// ship/reports/review-artifacts/T-023/s1-r2-astra/delta.test.ts (left intact), ported to receipt-confirmed consent
// (T-028 slice 3b, D-106). Each replacement below is on the D-111 list; "4" and "3 ignored ON" keep their assertions.
import { CONFIRM_TIMEOUT_MS } from "../src/sync/confirmQueue";
import { loadedHarness, state, type ReceiptHarness } from "../test-support/receiptHarness";

const off = state(false);
const on = state(true, true);
const mineOnly = state(true, false);
const offline = () => new Error("offline");
const tick = () => jest.advanceTimersByTimeAsync(0);
beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

const ready = (initial = off) => loadedHarness(initial);
const sent = (t: ReceiptHarness) => t.puts.map((put) => put.enabled);
const heldPost = (t: ReceiptHarness) => t.posts.find((post) => !post.settled)!;

it("3 OFF delivered during detached refresh must invalidate old mutual ON on attach",async()=>{
  const t = await ready();
  const loading = t.sync.load();
  t.sync.dispose();
  t.event(off); // detached: a refresh obligation, never a POST
  const posts = t.posts.length;
  t.gets[1]!.answer.resolve(on); // the stale read: no detached POST confirms it (D-111)
  await loading;
  expect(t.posts).toHaveLength(posts);
  t.sync.attach();
  expect(t.sync.getSnapshot()).toMatchObject({server:off,checking:true,view:{note:null,canCall:false}});
  expect(t.gets).toHaveLength(3);
  t.gets[2]!.answer.resolve(off); // the fresh read, confirmed
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({server:off,checking:false});
});

it("4 OFF pending at timeout is sent even when it equals cache",async()=>{
  const t = await ready();
  t.event(on);
  t.sync.flip(true);
  t.sync.flip(false);
  await jest.advanceTimersByTimeAsync(5000);
  expect(sent(t)).toEqual([false]);
});

it("5 a discarded verification must not renew the 5 second disable deadline",async()=>{
  const t = await ready(on);
  t.hold();
  t.event(mineOnly); // the offer's POST stays held: there is no GET 2 to resolve
  t.sync.flip(false);
  expect(sent(t)).toEqual([false]); // the single disable goes out at 0 ms
  await jest.advanceTimersByTimeAsync(4900);
  t.event(on);
  await jest.advanceTimersByTimeAsync(100);
  expect(sent(t)).toEqual([false]); // and is still the only one at 5 s
});

it("6 conflicting bursts coalesce into one follow-up",async()=>{
  const t = await ready();
  t.hold();
  t.event(on);
  for(let i=0;i<20;i++) t.event(i%2?on:off);
  expect(t.gets).toHaveLength(1);
  const other = t.server.issue(off); // another session confirms first, so the held POST conflicts
  t.server.confirm(other.receipt);
  heldPost(t).confirm();
  await tick();
  expect(t.gets).toHaveLength(2); // one recovery read covers the whole burst
  t.release();
  t.gets[1]!.answer.resolve(off);
  await tick();
  expect(t.gets).toHaveLength(2);
  expect(t.sync.getSnapshot()).toMatchObject({server:off,checking:false});
});

it("detached write retains OFF despite matching ON echo",async()=>{
  const t = await ready();
  t.sync.flip(true);
  t.sync.dispose();
  t.event(off);
  const echo = t.event(on);
  const posts = t.posts.length;
  t.puts[0]!.answer.resolve(echo); // the PUT reply is confirmed even with no view; the events were not
  await tick();
  expect(t.gets).toHaveLength(1);
  expect(t.posts).toHaveLength(posts + 1); // exactly the reply's POST: no idle detached confirmation
  t.sync.attach();
  expect(t.sync.getSnapshot().checking).toBe(true);
  expect(t.gets).toHaveLength(2);
  t.gets[1]!.answer.resolve(off); // recover the fresh OFF
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({server:off,checking:false});
});

it("detaching retains live retry across early reattach",async()=>{
  const t = await ready();
  t.hold();
  t.event(on);
  heldPost(t).fail(offline()); // the event's confirmation is lost...
  await tick();
  t.gets[1]!.answer.reject(offline()); // ...and so is the recovery read
  await tick();
  t.sync.dispose();
  await jest.advanceTimersByTimeAsync(999);
  t.sync.attach();
  expect(t.gets).toHaveLength(2);
  await jest.advanceTimersByTimeAsync(1);
  expect(t.gets).toHaveLength(3);
});

it("idle detached explicit load starts no request",async()=>{
  const t = await ready();
  t.sync.dispose();
  const posts = t.posts.length;
  void t.sync.load();
  expect(t.gets).toHaveLength(1);
  expect(t.posts).toHaveLength(posts); // and no POST until attach
});

it("8 stale rejected verification after accepted refresh cannot delay OFF",async()=>{
  const t = await ready();
  t.hold();
  t.event(on);
  const lost = heldPost(t);
  const loading = t.sync.load();
  t.gets[1]!.answer.resolve(on);
  await jest.advanceTimersByTimeAsync(CONFIRM_TIMEOUT_MS); // the event's POST times out and the refresh's own POST goes next
  t.posts.at(-1)!.confirm(); // the explicit refresh is confirmed (the timed-out POST is still unsettled, so not `heldPost`)
  await loading;
  lost.fail(offline()); // the late rejection of the timed-out POST is ignored
  await tick();
  t.event(off);
  heldPost(t).confirm(); // the OFF is confirmed at once
  await tick();
  expect(t.gets).toHaveLength(2);
  expect(t.sync.getSnapshot()).toMatchObject({server:off,checking:false});
});

it("5 timeout requires one fresh read even if reply matches the hint",async()=>{
  const t = await ready(on);
  t.hold(); // hold the OFF confirmation
  const pending = t.event(off);
  t.sync.flip(false);
  expect(sent(t)).toEqual([false]); // the single disable is sent at once, never retired from the unconfirmed offer
  t.puts[0]!.answer.resolve(off);
  t.server.expire(pending);
  heldPost(t).confirm(); // the offer's receipt is expired: the reply's POST is covered by the one recovery read
  await tick();
  expect(t.gets).toHaveLength(2);
  t.release();
  t.gets[1]!.answer.resolve(off);
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({server:off,checking:false});
  expect(t.gets).toHaveLength(2);
});

it("3 ignored ON while detached can erase the queued OFF",async()=>{
  const t = await ready();
  t.sync.flip(true);
  t.sync.flip(false);
  t.puts[0]!.answer.reject(offline());
  await tick();
  // Verification captures OFF, another session enables, then our queued OFF is still due.
  t.sync.dispose();
  t.event(on);
  t.gets[1]!.answer.resolve(off);
  await tick();
  await jest.advanceTimersByTimeAsync(5000);
  expect(sent(t)).toEqual([true,false]);
});

it("5 a late answer distinct from cache is discarded, one fresh GET follows",async()=>{
  const t = await ready();
  t.sync.flip(true);
  t.sync.flip(false);
  t.puts[0]!.answer.reject(offline());
  await tick();
  await jest.advanceTimersByTimeAsync(4999);
  expect(sent(t)).toEqual([true,false]); // D-111: nothing waits for a read or a timer
  await jest.advanceTimersByTimeAsync(1);
  expect(sent(t)).toEqual([true,false]);
  const other = t.server.issue(off); // another session confirms the OFF: GET 2's base is overtaken
  t.server.confirm(other.receipt);
  t.puts[1]!.answer.reject(offline()); // both writes failed ambiguously
  await tick();
  expect(t.gets).toHaveLength(3);
  t.gets[1]!.answer.resolve(on); // the stale answer: its receipt conflicts
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({server:off,checking:true});
  t.gets[2]!.answer.resolve(off);
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({server:off,checking:false});
  expect(t.gets).toHaveLength(3);
});
