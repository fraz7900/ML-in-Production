// Copy into apps/mobile/__tests__ at 8a20bf1 and run Jest --runInBand --runTestsByPath.
import { ApiError } from "../src/api/errors";
import { loadedHarness, state, tick } from "../test-support/receiptHarness";

test("1905 an ambiguous OFF that never reached the server cannot satisfy unconditional R9", async () => {
  const t = await loadedHarness(state(true, true));
  t.sync.flip(false);
  t.puts[0]!.answer.reject(new ApiError("network", 0));
  await tick();
  t.gets[1]!.answer.resolve(state(true, true));
  await tick();
  t.sync.resync();
  t.gets[2]!.answer.resolve(state(true, true));
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({checking:false, server:{mine:false}});
});

test("1905 a timed-out enable can still commit after the user's newer OFF", async () => {
  const t = await loadedHarness(state(false));
  t.sync.flip(true);
  t.sync.flip(false);
  t.puts[0]!.answer.reject(new ApiError("network", 0)); // local failure, server work pending
  await tick();
  // Answer the verification GET before processing the second PUT.
  t.gets[1]!.answer.resolve(state(false));
  await tick();
  let mine = t.puts[1]!.enabled;
  expect(mine).toBe(false);
  t.puts[1]!.answer.resolve(t.server.issue(state(mine)));
  await tick();
  mine = t.puts[0]!.enabled; // delayed server execution, no echo delivered
  t.server.issue(state(mine, mine));
  t.sync.resync();
  t.gets[2]!.answer.resolve(state(mine, mine));
  await tick();
  expect(t.sync.getSnapshot()).toMatchObject({checking:false, server:{mine:false}});
});
