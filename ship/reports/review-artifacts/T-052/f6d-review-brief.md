# Review of the erasing job with F6d (T-052 E6, CRITICAL): fresh Astra = S, fresh Opus = O

You wrote none of it. **`f6bc-review-brief.md` beside this file holds in full:** what the job does, reading list, the seven tasks, what is known, rules, result format. This page says only what is different. The exact head stands in your start message. F6d is the one narrow repair after the FAIL of F6b and F6c (D-269); its goal: `f6d-brief.md`; the builder's report, claims: `f6d-build/`.

- **S:** Astra reviewed F6b and F6c at `82e95d4d609236f394db67c0ac746d193a38fb16`: FAIL on 578, 602 = 590, 750, 751 (`data/reviews/t052-f6bc-astra-r2.json`, probes `f6r-s/`). Your delta is `82e95d4d..<head>` only, with tasks A to E below.
- **O:** no Opus review of F6b and F6c was ever finished. Your subject is `1155aa46..<head>`, tasks 1 to 7 of the older brief with F6d as its newest part, and A to E below. Use the old probes, trust none of their conclusions.

**A. The rows of `f6d-brief.md`,** each by its old probe, unchanged where it can run: `overflow.mts`, `small.mts` (602 = 590), `holds.mts` (578), the two operator commands (750), the setting (751), 752; the four test points 753, 538, 564, 570.
**B. The mark in `loop.ts`.** Does every due pair get its turn within one trip around, for any number of failing pairs, any page size, pairs with the same moment and only another id, pairs that come in or go out during the trip, and a pair whose time changes? A pair whose many messages need more than one round: does it go on, and can it keep the others waiting for ever? What do a restart and two servers at once do? Is the moment compared exactly, whatever time zone or date style the connection has? What does the sorting cost with 100,000 friendships (one `EXPLAIN ANALYZE`)?
**C. COMMIT in `transact` (`db.ts`).** With the option: the limit covers work inside COMMIT, seen from a second connection. Time already over; `SET LOCAL` refused, late, or the connection lost there; ROLLBACK that fails; `HttpError` with `commit`: right error out, the client released exactly once, and never healthy when it is not. Can the caller hear "failed" for work that was committed, and what does the job do then? Without the option: not one statement more.
**D. The operator:** do `check`, `dry-run` and the job count the same chats at the same moment, also with a clock that was set back? Does a missing setting end before the database is touched, in every environment that `index.ts` treats so?
**E. Your own faults,** at least six, not the builder's: file cache off, each proven loaded by a mark.

**Known, not to be reported again:** the slow answer of the `SET` itself (`timing.mts`); erasing is off until F7; the older brief's list.
**New ids:** S `F-T-052-780` to `789`, scratch `data/f6d-s/`, database `yaarian_f6ds_test`. O `F-T-052-730` to `749`, scratch `data/f6d-o/`, database `yaarian_f6do_test`. Result `t052.json` there, with a `verdict` at the exact head.
The orchestrator ran the whole server suite, typecheck and lint: do not repeat them.
