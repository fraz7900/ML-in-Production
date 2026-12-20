// Run in apps/mobile/__tests__ with jest --runInBand s3-astra-94 on 682c50f.
// The Astra reviewer's probes, committed unchanged first (b4f40e0). ONE adaptation in the fix commit: the two 1812 probes'
// steps could not reach revision 3 under the specified behaviour (the given-up ON POST raises a recovery read that covers
// and discards the OFF queued behind it, so no OFF POST exists), so each now answers the recovery GET with the server's
// OFF and confirms that OFF's own POST; the reviewer's assertion (server revision 3) is kept.
import { loadedHarness, state, tick, ReceiptServer } from "../test-support/receiptHarness";
import { manualSchedule, routedClient, signedInApp } from "../test-support/scopeHarness";
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { FRIENDSHIP } from "../test-support/fixtures";
import { ApiError } from "../src/api/errors";
test("1801 integration: GET offer suppresses old mutual UI", async () => {
  const t = await loadedHarness(state(true,true));
  t.hold();
  t.sync.resync();
  t.gets[1]!.answer.resolve(state(false));
  await tick();
  expect(t.posts.length).toBe(2);
  expect(t.sync.getSnapshot()).toMatchObject({checking:true, view:{canCall:false,note:null}});
});
test("1803 delayed duplicate OFF reply cannot retire the next disable after newer ON", async () => {
  const t = await loadedHarness(state(true));
  t.sync.flip(false);
  const echo = t.event(state(false));
  await tick();
  t.event(state(true)); // another session enabled after OFF confirmed
  await tick();
  t.puts[0]!.answer.resolve(echo);
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({checking:false,view:{checked:true}});
  t.sync.flip(false);
  expect(t.puts.map(p => p.enabled)).toEqual([false,false]);
});
test("1804 401 cannot dispatch a held enable", async () => {
  const wire = routedClient();
  const app = await signedInApp(wire.client,{consentProtocol:2});
  const server = new ReceiptServer();
  const sync = consentSyncFor(app.scope(), FRIENDSHIP)!;
  const loading = sync.load();
  wire.reply(wire.gets()[0]!, server.issue(state(false)));
  await tick();
  wire.reply(wire.posts()[0]!, {revision:1});
  await loading;
  sync.onEvent(server.issue(state(false)));
  sync.flip(true);
  expect(wire.puts().length).toBe(0);
  wire.unauthorized(wire.posts()[1]!);
  await tick();
  expect(app.scope().state).toBe("closed");
  expect(wire.puts().length).toBe(0);
});
test("1805 retired resource no longer offers calls after GET 404", async () => {
  const t = await loadedHarness(state(true,true));
  expect(t.sync.getSnapshot().view.canCall).toBe(true);
  const p = t.sync.load();
  t.gets[1]!.answer.reject(new ApiError("not_found",404));
  await p;
  expect(t.sync.getSnapshot().view.canCall).toBe(false);
});
test("1806 echo queued first does not erase detached writer's reply", async () => {
  const t = await loadedHarness(state(true));
  t.hold();
  t.event(state(true,true));
  t.posts[1]!.commit();
  t.sync.flip(false);
  const echo = t.event(state(false));
  t.puts[0]!.answer.resolve(echo);
  await tick();
  t.sync.dispose();
  t.posts[1]!.reply();
  await tick();
  expect(t.posts.length).toBe(3);
});
test("1807 the actual view attach plus load must only issue one owed read", async () => {
  const t = await loadedHarness(state(false));
  t.sync.dispose();
  t.event(state(true));
  t.sync.attach();
  void t.sync.load(); // ConsentToggle.tsx effect
  expect(t.gets.length).toBe(2);
});
test("1808 failed recovery POST must wait for backoff before another GET", async () => {
  const clock = manualSchedule();
  const t = await loadedHarness(state(false), {schedule:clock.schedule});
  t.hold();
  t.event(state(true));
  t.posts[1]!.fail(new Error("offline"));
  await tick();
  t.gets[1]!.answer.resolve(state(true));
  await tick();
  t.posts[2]!.fail(new Error("offline"));
  await tick();
  expect(clock.live(1000)).toBe(1);
  expect(t.gets.length).toBe(2);
});
test("1811 trigger burst must coalesce under section 5",async()=>{
  const t = await loadedHarness(state(false));
  t.sync.resync();
  t.sync.resync();
  t.sync.resync();
  expect(t.gets.length).toBe(2); // initial + one current
  t.gets[1]!.answer.resolve(state(true));
  await tick();
  expect(t.gets.length).toBe(3); // one follow-up
});
test("1812 verify the higher OFF in consentReceipts.test.ts:134-149 actually committed",async()=>{
  const clock = manualSchedule();
  const t = await loadedHarness(state(false), {schedule:clock.schedule});
  t.hold();
  t.event(state(true));
  const slow = t.posts.filter(p=>!p.settled)[0]!;
  slow.commit();
  t.event(state(false));
  clock.fire(10000);
  await tick();
  t.gets[1]!.answer.resolve(state(false)); // the recovery read carries the server's OFF
  await tick();
  t.posts.filter(p=>!p.settled).find(p=>p!==slow)!.confirm();
  await tick();
  expect(t.server.revision).toBe(3);
});
test("1812 trace 2b also needs an actual OFF commit before the late ON",async()=>{
  const clock = manualSchedule();
  const t = await loadedHarness(state(false), {schedule:clock.schedule});
  t.hold();
  t.event(state(true));
  const slow = t.posts.find(p=>!p.settled)!;
  slow.commit();
  t.event(state(false));
  clock.fire(10000);
  await tick();
  t.gets[1]!.answer.resolve(state(false)); // the recovery read carries the server's OFF
  await tick();
  t.posts.filter(p=>!p.settled).find(p=>p!==slow)!.confirm();
  await tick();
  expect(t.server.revision).toBe(3);
});
