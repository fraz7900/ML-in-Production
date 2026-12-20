import { loadedHarness, state, tick } from "../test-support/receiptHarness";

test("1821 a promoted ON still needs a reversal after the previous OFF confirmation arrives", async () => {
  const t = await loadedHarness(state(true));
  t.hold();
  t.sync.flip(false);
  t.puts[0]!.answer.resolve(state(false));
  await tick();
  const firstOff = t.posts[1]!;
  expect(firstOff.commit()).toBe(2);
  t.sync.flip(true);
  const echo = t.event(state(true));
  t.puts[1]!.answer.resolve(echo);
  await tick();
  firstOff.reply();
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({checking:true, view:{checked:true}});
  t.sync.flip(false);
  expect(t.puts.map(p => p.enabled)).toEqual([false,true,false]);
});
