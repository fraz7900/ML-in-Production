# The app repair F5b + F5c (T-048, T-052, T-054, T-055), app only: fresh Astra = S, fresh Opus = O

You wrote none of it. **`f5b-review-brief.md` beside this file holds in full:** reading list, tasks 1 to 5, rules, result format. This page says only what is different. My message names the head and your folder.

- F5 `2763e844` was reviewed by both. F5b `998c7bee` was reviewed by Opus alone: T-052, T-054, T-055 PASS, T-048 FAIL on 750. F5c is the narrow repair of that (`f5c-brief.md`, its table is the goal; the builder's report, claims: `f5c-build/`).
- **S:** your delta is `2763e844..<head>`, everything. Tasks 1 to 5 of the F5b brief, and A and B below. Form your own judgement first; read `data/reviews/t0*-f5b-opus.json` only afterwards, to compare.
- **O:** your delta is `998c7bee..<head>` only. Points 750, 751, 753 (first half) and 700 with the reproductions in `f5b-o/` (Q4a, Q5, P1, P2, P5), and A and B below. The parts of F5b that this delta does not touch were passed already: no second round about them.

**A. The rule of F5c: who takes a receipt must be able to say it now, and what was said once is never said again.** Look for an order in which a receipt is said by nobody or twice: a form covered and uncovered, two forms, a form that closes itself under the cover, two receipts one after the other (one of them under a cover), the chat that goes away beneath, a tab, "Back", a profile, a new sign-in. iOS is counted at the announcement, Android at the live line.
**B. Does the uncovered way still behave as before?** The form's own thanks, its closing, words the person changed in the meantime, a Block at the same time.

**Known, not to be reported again (backlog):** 743 = 732, F-T-054-200, 752, 753 second half (Android, a Block right after), F-T-054-220, 221, and an answer that comes IN TIME under a cover, which is silent since before F5.

**New ids:** S `F-T-048-760` to `769`, `F-T-052-710` to `719`, `F-T-054-230` to `239`, `F-T-055-405` to `409`, scratch and results `data/f5c-s/`. O `F-T-048-770` to `779`, `F-T-052-720` to `729`, `F-T-054-240` to `249`, `F-T-055-410` to `414`, scratch and results `data/f5c-o/`. One file for each task (`t048.json`, `t052.json`, `t054.json`, `t055.json`), each with a verdict at the exact head, also when it has no finding. The orchestrator ran the full app suite, typecheck and lint at the head; do not repeat the full run.
