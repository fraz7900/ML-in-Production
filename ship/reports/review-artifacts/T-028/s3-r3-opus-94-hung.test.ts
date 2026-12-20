// Opus round-3 delta probe (F-T-028-1902, PR #94 at 8a20bf1). Copy into apps/mobile/__tests__/ and run
// `npx jest s3-r3-opus-94-hung`. PASSES on 8a20bf1: it documents the behaviour. A reconnect or foreground resync that
// arrives while an earlier GET has not answered only joins the queued follow-up (F-T-028-1811, client-sync section 5);
// the API has no request timeout (sync/resource.ts), so a GET stuck on a dead connection holds every later REST resync
// back until it answers.
import { loadedHarness, state, tick } from "../test-support/receiptHarness";

test("1902 a resync trigger behind a GET that never answers starts no read", async () => {
  const t = await loadedHarness(state(false));
  t.sync.attach();
  void t.sync.load(); // a later explicit load: its GET hangs (half-open connection after a network change)
  await tick();
  expect(t.gets).toHaveLength(2);
  t.sync.resync(); // the socket re-opens
  t.sync.resync(); // the app returns to the foreground
  await tick();
  expect(t.gets).toHaveLength(2); // no REST resync has started, and none will until the hung GET answers
});
