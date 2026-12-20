import { loadedHarness, state, tick } from "../test-support/receiptHarness";

test("1909 a pending OFF is serialized and can be superseded before dispatch (M4)", async () => {
  const t = await loadedHarness(state(false));
  t.sync.flip(true);
  t.sync.flip(false);
  expect(t.puts.map(p => p.enabled)).toEqual([true]);
  t.sync.flip(true);
  t.puts[0]!.answer.resolve(state(true));
  await tick();
  expect(t.puts.map(p => p.enabled)).toEqual([true]);
});

test("1909 a conflicted offer stays unconfirmed even after recovery verifies", async () => {
  const t = await loadedHarness(state(true, false));
  t.hold();
  t.sync.resync();
  t.gets[1]!.answer.resolve(state(true, false));
  await tick();
  t.event(state(true, true));
  expect(t.posts[1]!.confirm()).toBe(1);
  await tick();
  expect(t.posts[2]!.confirm()).toBe(-1);
  await tick();
  t.gets[2]!.answer.resolve(state(true, true));
  await tick();
  expect(t.posts[3]!.confirm()).toBe(2);
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({checking:false,view:{canCall:true}});
});
