// Run in apps/mobile/__tests__ with Jest on 8a20bf1. Each test states the desired safety property.
import { ApiError } from "../src/api/errors";
import { loadedHarness, state, tick } from "../test-support/receiptHarness";

test("1901 literal R7: an unanswered refresh after silent revoke marks doubt", async () => {
  const t = await loadedHarness(state(true, true));
  t.sync.resync();
  t.gets[1]!.answer.reject(new ApiError("network", 0));
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({checking:true,view:{canCall:false,note:null}});
});

test("1902 no verified mutual reappearance during an unresolved OFF followed by ON", async () => {
  const t = await loadedHarness(state(true, true));
  t.sync.flip(false);
  const off = t.server.issue(state(false)); // committed, hold both reply and echo
  expect(t.sync.getSnapshot().view.canCall).toBe(false);
  t.sync.flip(true); // still waiting for OFF reply, no second PUT yet
  expect(t.puts.map(w => w.enabled)).toEqual([false]);
  const pending = t.sync.getSnapshot();
  t.puts[0]!.answer.resolve(off);
  await tick();
  expect(pending.view).toMatchObject({canCall:false,note:null});
});

test("1903 a confirmed other-session OFF before the old ON reply must not swallow a fresh enable", async () => {
  const t = await loadedHarness(state(false));
  t.sync.flip(true);
  const oldOn = t.server.issue(state(true)); // A committed, reply held
  t.event(state(false)); // B committed OFF, own-account echo delivered to A
  await tick();
  expect(t.posts[1]!.settled).toBe(true);
  expect(t.posts[1]!.error).toBeNull();
  t.sync.flip(false);
  t.sync.flip(true);
  t.puts[0]!.answer.resolve(oldOn);
  await tick();
  expect(t.posts[2]!.error).toMatchObject({code:"conflict"});
  t.gets[1]!.answer.resolve(state(false));
  await tick();
  expect(t.puts.map(w => w.enabled)).toEqual([true,true]);
});

test("1904 section 11.4: detached reversal after ambiguous enable sends OFF without a GET", async () => {
  const t = await loadedHarness(state(false));
  t.sync.flip(true);
  t.sync.flip(false);
  t.sync.dispose();
  t.puts[0]!.answer.reject(new ApiError("network", 0));
  await tick();
  expect(t.puts.map(w => w.enabled)).toEqual([true,false]);
  expect(t.gets).toHaveLength(1);
});
