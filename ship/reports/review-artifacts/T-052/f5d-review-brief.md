# The app repair F5d (T-048, T-052, T-054, T-055), one line, app only: fresh Astra = S, fresh Opus = O

You wrote none of it. **`f5b-review-brief.md` beside this file holds in full:** reading list, rules, result format. Head: `74e78f3630b5d51e07f7ac389dec5e8a158bbb83` on `agent/T-052-f5d-one-receipt`. The user allowed this last narrow pass (D-565); goal: `f5d-brief.md`; the builder's report, claims: `f5d-build/`.

- **S:** Astra passed `881de509` except for F-T-048-760 (`data/reviews/t0{48,52,54,55}-f5c-astra.json`, reproductions `f5c-s/`). Your delta is `881de509..74e78f36` only: one product line in `safetyOutbox.ts` and `f5dApp.test.ts`.
- **O:** Opus last looked at `998c7bee`. Your delta is `998c7bee..74e78f36`: F5c and F5d together, with everything `f5c-review-brief.md` asks of O (its points A and B too).

**Do**
1. 760 by the saved reproduction: thanks once when "Try again" fails after the first attempt was accepted; iOS at the announcement, Android at the live line; with and without words; 500 and timeout.
2. **What else reads `unseen`?** Every listener of `onSent` and every caller of `sent`. Is there an order in which a report's receipt is now said by NOBODY: the form open, covered, closed, another form, a new sign-in, the first receipt taken by a place that went away? A Block in the same state must behave exactly as before (friends list, leaving the chat).
3. Two real acceptances are two thanks, as before.
4. 762 and the rest of 700: do the two new tests hold the fault the finding names (a covered profile form that would always close, or loses what was sent; the saved fault `m11_onlyUnseen`)?
5. Your own faults in the changed line, one by one, cache off, each proven loaded.

**Known, not to be reported again (backlog):** 761, 743 = 732, F-T-054-200, 752, 753 second half, F-T-054-220, 221, an answer in time under a cover.
**New ids:** S `F-T-048-780` to `784`, `F-T-052-770` to `774`, `F-T-054-250` to `254`, `F-T-055-415` to `419`, results in `data/f5d-s/`. O `F-T-048-785` to `789`, `F-T-052-775` to `779`, `F-T-054-255` to `259`, `F-T-055-420` to `424`, results in `data/f5d-o/`. One file for each task (`t048.json`, `t052.json`, `t054.json`, `t055.json`), each with a `verdict` at the exact head, also when it has no finding. The orchestrator ran the full app suite (285 suites, 4,056 tests), typecheck and lint at this head: green; do not repeat the full run. It is a small review: keep it small.
