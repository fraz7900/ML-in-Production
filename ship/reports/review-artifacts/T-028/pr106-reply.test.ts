import { ApiError } from "../src/api/errors";
import { loadedHarness, state, tick } from "../test-support/receiptHarness";

test("1908 a settled OFF echo supersedes the prior ON reply even if the OFF reply is late", async () => {
  const t = await loadedHarness(state(false));
  t.hold();
  t.sync.flip(true);
  const on = t.event(state(true));
  t.sync.resync(); // G1 sent after the echo and before promotion
  t.puts[0]!.answer.resolve(on);
  await tick();
  t.posts[1]!.fail(new ApiError("network", 0)); // dropped before commit, doubt at echo arrival
  await tick();
  t.gets[1]!.answer.resolve(state(true));
  await tick();
  expect(t.posts[2]!.confirm()).toBe(2);
  await tick();
  expect(t.sync.getSnapshot().checking).toBe(false);
  t.sync.flip(false);
  const off = t.event(state(false));
  expect(t.posts[3]!.confirm()).toBe(3);
  await tick();
  t.puts[1]!.answer.resolve(off); // its own receipt already settled
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({checking:false, server:{mine:false}});
  t.sync.flip(true);
  expect(t.puts.map(p => p.enabled)).toEqual([true, false, true]);
});
