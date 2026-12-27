# Review of the app with F5g (T-048, T-052, T-054, T-055): fresh Astra = S, fresh Opus = O. A SMALL review

You wrote none of it. The exact head stands in your start message; branch `agent/T-048-f5g-one-thanks`. Delta: `637021c2b494def8f41ff0538d9112523d5ab50e..<head>`: about 25 product lines in `apps/mobile/src/ui/ReportPanel.tsx`, new `__tests__/f5gApp.test.ts`, one argument in `__tests__/t033-s3f-two-lines.test.ts`. Both reviewers passed the app at `637021c2`; F-T-048-795 (one accepted report thanked twice) was left and is repaired here before the merge.
Read: `f5g-brief.md` (what must be true, with what was settled on the way), `data/reviews/t048-f5f-opus.json`, `f5f-o/` (reproductions, `REPLAY.md`), `../T-052/f5f-review-brief.md` and, under it, `../T-052/f5b-review-brief.md` for the rubric, rules and result format. The builder's report, a claim: `f5g-build/REPORT.md`.

**The rule:** one accepted report is thanked once: never twice, never not at all. Two real 204s of which the first came under a cover may give two.

**Do**
1. 795 by the saved reproduction, unchanged, on iOS (announcement) and Android (live line), with and without words, second attempt failing with 500 and by time.
2. **Never none.** The failed second attempt is now silent, because the first answer's owner says the thanks. Is there a real order in the app in which that owner says nothing: the form left, closed, opened again for another message or reason, the Block confirmation open, a cover, sign-out, a suspension, a call, a practice card, "Try again" in the box?
3. **The reason for the changed test 701.** Claim: a report receipt with `unseen = false` is always the sender's own answer or an inherited one, and only one report is on its way at a time (D-466), so it can never meet an equal pending report of a form. Is that true in all callers of `sent`?
4. The rest of a success still happens after an inherited one: the form closes or stays as before, the words are cleared, the box is emptied, the message counts as reported.
5. An own 204 and every Block are unchanged.
6. 796: does the new test fail when the thanks is said again after a cover?
7. Two faults of your own (O: three), cache off, each proven loaded.

Measure any doubt against `637021c2`: what was already so there is pre-existing.

**Known, not to be reported again:** 797, 800, 801, 761, 743 = 732, 752, 753 second half, F-T-054-200, 220, 221; an answer in time under a cover; a late thanks with words, or beside a failed line, claimed behind the Block confirmation; the older briefs' lists.
**New ids:** S `F-T-048-802` to `806`, scratch `data/f5g-s/`. O `F-T-048-807` to `811`, scratch `data/f5g-o/`. Results `t048.json`, `t052.json`, `t054.json`, `t055.json` there, each with a `verdict` at the exact head (the last three may be short: this delta touches them only through the shared form); `decision` stays null; a short `REPLAY.md`.
The orchestrator runs the whole app suite, typecheck and lint: do not repeat them.
