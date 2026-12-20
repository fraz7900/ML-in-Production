import { loadedHarness, state, tick } from "../test-support/receiptHarness";

test("1822 a concurrent load failure must not release the first read's checking flag", async () => {
  const t = await loadedHarness(state(true, true));
  t.hold();
  t.sync.resync();
  t.gets[1]!.answer.resolve(state(false));
  await tick();
  const load = t.sync.load();
  const seen: boolean[] = [];
  t.sync.subscribe(() => seen.push(t.sync.getSnapshot().view.canCall));
  expect(t.posts[1]!.confirm()).toBe(2);
  t.gets[2]!.answer.reject(new Error("second GET lost"));
  await load;
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({ checking: false, server: { mine: false } });
  expect(seen).not.toContain(true);
});
