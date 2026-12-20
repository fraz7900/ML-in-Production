// Opus round-3 delta probe (F-T-028-1901, PR #94 at 8a20bf1). Copy into apps/mobile/__tests__/ and run
// `npx jest s3-r3-opus-94`. PASSES on 8a20bf1. FAILS (puts [true, false]: the user's ON reversal is lost) under the
// mutant that ignores the queue's `settledAs` and derives `replyOf` from the enqueue kind in consentSyncV2.ts
//   const replyOf = kind === "reply" && settledAs !== undefined ? offer.receipt : undefined;
// i.e. a promoted echo's confirmation treated as an event's. The whole mobile suite passes under that mutant: the 1821
// rule is only asserted for an older NON-promoted reply (s3-r2-astra-94, consentFixPass).
import { loadedHarness, state, tick } from "../test-support/receiptHarness";

test("1901 a promoted echo's late confirmation must not erase what my NEWER reply stated", async () => {
  const t = await loadedHarness(state(false)); // revision 1, OFF
  t.hold();
  t.sync.flip(true); // PUT ON
  const echo = t.event(state(true)); // its echo arrives first: queued as an event, its POST goes out
  t.puts[0]!.answer.resolve(echo); // the PUT reply carries the same receipt: the echo is promoted to my reply
  await tick();
  const echoPost = t.posts.at(-1)!;
  expect(echoPost.commit()).toBe(2); // the ON is durable as revision 2, the answer is delayed
  t.sync.flip(false); // PUT OFF (a turn-off never waits)
  await tick();
  t.puts[1]!.answer.resolve(state(false)); // my NEWER reply states OFF; its confirmation queues behind the echo
  await tick();
  echoPost.reply(); // the OLDER (promoted) confirmation arrives: confirmed becomes ON at revision 2
  await tick();
  t.sync.flip(true); // the user turns it back on: the server holds OFF (my newer reply), so this must be sent
  await tick();
  expect(t.puts.map((put) => put.enabled)).toEqual([true, false, true]);
});
