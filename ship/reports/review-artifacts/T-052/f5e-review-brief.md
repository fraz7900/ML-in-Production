# The app repair F5e (T-048, T-052, T-054, T-055), one change of place, app only: fresh Astra = S, fresh Opus = O

You wrote none of it. **`f5b-review-brief.md` beside this file holds in full:** reading list, rules, result format. Head: `bc70285ab964994adf1fca5b07679b69b3bb9b79` on `agent/T-052-f5e-one-place`. The user allowed this pass (D-568, question 61); goal: `f5e-brief.md`; the builder's report, claims: `f5e-build/`.

- **S:** Astra passed `74e78f36` except for F-T-048-780 (`data/reviews/t0{48,52,54,55}-f5d-astra.json`, reproductions `f5d-s/`). Your delta is `74e78f36..bc70285a` only: about 60 product lines in `safetyOutbox.ts` and `SignedInApp.tsx`, and `f5eApp.test.ts`.
- **O:** Opus last looked at `998c7bee`. Your delta is `998c7bee..bc70285a`: F5c, F5d and F5e together, with everything `f5c-review-brief.md` (its points A and B too) and `f5d-review-brief.md` ask.

**Do**
1. 780 by the saved reproduction (`f5d-s/remount.ts`, `receipt.test.ts`), unchanged: both ways of building anew, iOS at the announcement and Android at the live line, second attempt failing by 500, by timeout, and no second attempt.
2. **Exactly once, for every receipt the app takes over.** Is there an order in which the waiting thanks is said by NOBODY or TWICE: an "update" cover or the asking screen over it, a form open at the moment of building anew, a change of tab or chat before and after it was said, a second receipt while the first waits, the old screen leaving while the new one comes, a sign-out and another person, the box closing while a report is on its way?
3. **The new condition `profile.data === null`:** the thanks waits while the own profile is still loading. What if that load fails or takes for ever: does the person get the thanks later, and is that worse than before this change?
4. Drawing: `useSyncExternalStore` on the outbox. Does every change of the box that the screen used to follow still reach it; does a listener that publishes again (`clearThanksIfSaid` inside `subscribe`, `queueThanks` inside `sent`) lose or repeat something for the other listeners? No endless round, no old line for one frame.
5. A Block, the unsent box, drafts and the friends list behave exactly as before.
6. Your own faults in the changed lines, one by one, cache off, each proven loaded.

**Known, not to be reported again (backlog):** 761, 743 = 732, F-T-054-200, 752, 753 second half, F-T-054-220, 221, an answer in time under a cover.
**New ids:** S `F-T-048-790` to `794`, `F-T-052-790` to `794`, `F-T-054-260` to `264`, `F-T-055-425` to `429`, results in `data/f5e-s/`. O `F-T-048-795` to `799`, `F-T-052-795` to `799`, `F-T-054-265` to `269`, `F-T-055-430` to `434`, results in `data/f5e-o/`. One file for each task (`t048.json`, `t052.json`, `t054.json`, `t055.json`), each with a `verdict` at the exact head, also when it has no finding. The orchestrator ran the full app suite (286 suites, 4,073 tests), typecheck and lint at this head: green; do not repeat the full run. It is a small review: keep it small.
