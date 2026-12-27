# Review of the app with F5h (T-048, T-052, T-054, T-055): fresh Astra = S, fresh Opus = O. A SMALL review, the last delta round of this slice

You wrote none of it. The exact head stands in your start message; branch `agent/T-048-f5h-kept-thanks`. Delta: `d8b6aeadc626bc7d3624d8e2e000c987ff70729b..<head>`: about 15 product lines in `apps/mobile/src/viewmodel/safetyOutbox.ts` and one line less in `src/SignedInApp.tsx`, new `__tests__/f5hApp.test.ts`. At `d8b6aead` one reviewer failed the app on F-T-048-802 (the other called the same order MINOR, F-T-048-807); T-052, T-054 and T-055 passed twice.
Read: `f5h-brief.md`, `data/reviews/t048-f5g-astra.json`, `data/reviews/t048-f5g-opus.json`, `f5g-s/` and `f5g-o/` (reproductions, `REPLAY.md`), `../T-052/f5f-review-brief.md` and, under it, `../T-052/f5b-review-brief.md` for the rubric, rules and result format. The builder's report is a claim.

**The rule:** one accepted report is thanked once: never twice, never not at all. Two real 204s may give one or two.

**Do**
1. 802, 807 and 797 by the saved reproductions, unchanged, on iOS and Android.
2. **Never twice.** The outbox now queues a thanks for every `unseen` report receipt that no listener claimed. Is there an order in which a screen says it AND the outbox keeps it: a covered form that says it quietly, a form whose failed line takes it, a rebuilt app, a call's own form, the box's "Try again", a practice card?
3. **Never at the wrong moment:** not while the suspended notice stands, not after sign-out or an ended sign-in, not in the next person's session on the same phone.
4. **The nested receipt.** `sent()` now puts the claim of an enclosing receipt back in a `finally`. Can a listener really cause a second `sent()`? If so: is each of the two receipts thanked rightly? If a listener throws: is the state after it no worse than before?
5. The Block half of the app's listener (`reloadFriends`) and every Block are unchanged.
6. 795 and 796 stay fixed.
7. Two faults of your own (O: three), cache off, each proven loaded.

Measure any doubt against `d8b6aead` and `637021c2`: what was already so there is pre-existing.

**Known, not to be reported again:** 800, 801, 761, 743 = 732, 752, 753 second half, F-T-054-200, 220, 221; an answer in time under a cover; a late thanks with words, or beside a failed line, claimed behind the Block confirmation; the older briefs' lists.
**New ids:** S `F-T-048-812` to `816`, scratch `data/f5h-s/`. O `F-T-048-817` to `821`, scratch `data/f5h-o/`. Results `t048.json`, `t052.json`, `t054.json`, `t055.json` there, each with a `verdict` at the exact head (the last three may be short); `decision` stays null; a short `REPLAY.md`.
The orchestrator runs the whole app suite, typecheck and lint: do not repeat them. Leave your scratch until I say it is copied.
