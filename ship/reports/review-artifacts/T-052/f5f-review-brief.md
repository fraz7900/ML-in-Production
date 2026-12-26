# The app repair F5f (T-048, T-052, T-054, T-055), four product lines, app only: fresh Astra = S, fresh Opus = O

You wrote none of it. **`f5b-review-brief.md` beside this file holds in full:** reading list, rules, result format. The exact head stands in your order; branch `agent/T-052-f5f-thanks-line`. The user allowed this pass (D-574, question 63); goal: `f5f-brief.md`; the builder's report, claims: `f5f-build/`.

- **S:** Astra passed `bc70285a` except for F-T-048-790 (`data/reviews/t0{48,52,54,55}-f5e-astra.json`, reproductions `f5e-s/`). Your delta is `bc70285a..<head>` only: four changed lines in `SignedInApp.tsx` and `f5fApp.test.ts`.
- **O:** Opus last looked at `998c7bee`. Your delta is `998c7bee..<head>`: F5c, F5d, F5e and F5f together, with everything `f5c-review-brief.md` (its points A and B too), `f5d-review-brief.md` and `f5e-review-brief.md` ask, except point 3 of the last one: that condition is gone.

**Do**
1. 790 by the saved reproductions (`f5e-s/wait.test.ts`, `check.test.ts`, `remount.ts`), unchanged: iOS at the announcement, Android at the live line, both ways of building anew, the own profile failing and never answering.
2. **The condition is gone:** is there now a screen on which the thanks is said although nobody can see or hear it, or said and gone at once? The waiting screen, the setup screen, the tabs, a chat, the "update" cover, the asking screen, the notice for a suspended or barred person, a form open.
3. **The key keeps the line and the storage notice in place** when the screen under them changes (waiting, setup, tabs, chat). Does either now stay longer than it should, or stay silent where it was announced before? The banner also carries `Notice` with the storage problem.
4. Do the new tests really prove "once" and "still to be seen"? The builder names one planted fault that no test catches (key left out in the chat branch) and says why; is the reason true?
5. Your own faults in the changed lines, one by one, cache off, each proven loaded.

**Known, not to be reported again (backlog):** 761, 743 = 732, F-T-054-200, 752, 753 second half, F-T-054-220, 221, an answer in time under a cover.
**New ids:** S `F-T-048-800` to `804`, `F-T-052-800` to `804`, `F-T-054-270` to `274`, `F-T-055-440` to `444`, results in `data/f5f-s/`. O `F-T-048-795` to `799`, `F-T-052-795` to `799`, `F-T-054-265` to `269`, `F-T-055-430` to `434`, results in `data/f5f-o/`. One file for each task (`t048.json`, `t052.json`, `t054.json`, `t055.json`), each with a `verdict` at the exact head, also when it has no finding. The orchestrator ran the full app suite, typecheck and lint at this head: green; do not repeat the full run. S is a very small review: keep it small.
