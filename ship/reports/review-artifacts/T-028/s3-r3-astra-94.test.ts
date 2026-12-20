import { loadedHarness, state, tick } from "../test-support/receiptHarness";

test("1821 an earlier OFF read confirmation cannot retire the next disable after an ON echo", async () => {
  const t = await loadedHarness(state(true));
  t.hold();
  t.sync.flip(false);
  // The PUT committed. A resync observes OFF before the PUT response arrives.
  t.sync.resync();
  t.gets[1]!.answer.resolve(state(false));
  await tick();
  const off = t.posts[1]!;
  expect(off.commit()).toBe(2);
  t.puts[0]!.answer.resolve(state(false));
  await tick();
  t.sync.flip(true);
  const echo = t.event(state(true));
  t.puts[1]!.answer.resolve(echo);
  await tick();
  off.reply();
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({checking:true, view:{checked:true}});
  t.sync.flip(false);
  expect(t.puts.map(p => p.enabled)).toEqual([false,true,false]);
});
