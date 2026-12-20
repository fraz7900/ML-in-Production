import { loadedHarness, state, tick } from "../test-support/receiptHarness";
test.each(["success","lost"])("1822 GET settlement %s cannot re-publish the old mutual action", async outcome => {
  const t = await loadedHarness(state(true,true));
  t.hold();
  t.sync.resync();
  t.gets[1]!.answer.resolve(state(false));
  await tick();
  const shown:boolean[] = [];
  t.sync.subscribe(() => shown.push(t.sync.getSnapshot().view.canCall));
  if(outcome==="success") expect(t.posts[1]!.confirm()).toBe(2);
  else t.posts[1]!.fail(new Error("lost"));
  await tick();
  expect(shown).not.toContain(true);
});
