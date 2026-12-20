// Opus second review of PR #106 (client-sync.md section 11, D-126) at 89327fd. Run against the governed code
// (#94 head 8a20bf1, which #106 sits on): copy into apps/mobile/__tests__/ and run
//   npx jest --runInBand --no-cache --runTestsByPath __tests__/pr106-opus.test.ts
// Each test encodes a check the page prescribes and shows a concrete schedule on which following the page is wrong.
import { ApiError } from "../src/api/errors";
import { consentToggleView } from "../src/viewmodel/consent";
import { loadedHarness, state, tick } from "../test-support/receiptHarness";

describe("F-T-028-1921: section 11 R4/R8 and the 11.4 check 'note and call action equal f(C) when not checking'", () => {
  it("a pending turn-off is not 'checking', so the page's check demands the call action while the user has turned consent off", async () => {
    // Schedule (page vocabulary): C = on, mutual, rev 1; flip(false); W1 not yet answered. Nothing is in Q, no doubt,
    // no read is applying: R4 makes checking false, so R4/R8 ("computed from C alone", "a function of (C, checking)
    // only") and the 11.4 check require note = "you can both call" and canCall = true.
    const t = await loadedHarness(state(true, true));
    t.sync.flip(false);
    await tick();
    const snap = t.sync.getSnapshot();
    expect(t.puts.map((p) => p.enabled)).toEqual([false]); // the turn-off is in flight
    expect(snap.checking).toBe(false); // R4: a PUT in flight is not part of `checking`
    expect(snap.server).toMatchObject({ mine: true, mutual: true }); // C
    expect(snap.view.canCall).toBe(false); // the current, correct behaviour: optimisticConsent hides it
    // The page's check (11.4 "Checks", R8): equal f(C) when not checking. FAILS on 8a20bf1, i.e. the page rejects the
    // correct behaviour and an implementation that satisfies it shows "you can both call" + Call after a turn-off.
    expect(snap.view.canCall).toBe(consentToggleView(snap.server).canCall);
  });
});

describe("F-T-028-1922: S1 is enumerated in 'full' mode but a lose/backoff loop never quiesces within 24 choices", () => {
  it("every lose(G)+fire(backoff) pair is two legal choices that send one more GET: the length bound is always hit", async () => {
    const timers: Array<() => void> = [];
    const schedule = (run: () => void) => {
      timers.push(run);
      return () => undefined;
    };
    const t = await loadedHarness(state(true, true), { schedule });
    // On 8a20bf1 a lost NON-verifying GET ends quietly; the page's R7 ("a read's failure (mark at its start)") makes every
    // lost GET a doubt source, so in S1 the first lost GET already starts this loop. Here the loop is entered through a
    // doubt (a lost confirmation) so that it runs on the current code: from then on each read is a verifying read.
    t.hold();
    t.sync.resync(); // S1 script action 1 (choice 1)
    t.gets.at(-1)!.answer.resolve(state(true, false)); // serve(G1) deliver(G1): friend revoked silently
    await tick();
    t.posts.at(-1)!.fail(new ApiError("network", 0)); // lose(P1) after serve: doubt, backoff
    await tick();
    // (timers also holds the confirmation timeout of P1; firing it is a no-op once P1 has settled)
    let choices = 6;
    let rounds = 0;
    const lengths: number[] = [];
    while (choices < 24) {
      const get = t.gets.at(-1)!;
      get.answer.reject(new ApiError("network", 0)); // lose(Gn): a legal full-mode choice (after serve)
      await tick();
      choices += 2; // serve(Gn) + lose(Gn)
      const due = timers.splice(0); // the backoff (and P1's confirmation timeout, a no-op once P1 has settled)
      if (due.length === 0) break;
      for (const fire of due) fire(); // fire(backoff): a legal full-mode choice
      await tick();
      choices += 1;
      rounds += 1;
      lengths.push(t.gets.length);
    }
    // After >= 24 choices a GET is still unanswered: the schedule hit the length bound that S1 asserts is never hit.
    expect(choices).toBeGreaterThanOrEqual(24);
    expect(lengths).toEqual(lengths.map((_, i) => lengths[0]! + i)); // one more GET per lose+fire round, without end
    expect(t.sync.getSnapshot().checking).toBe(true); // not quiescent
  });
});
