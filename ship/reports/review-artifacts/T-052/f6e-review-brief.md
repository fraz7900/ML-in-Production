# Review of the erasing job with F6e (T-052 E6, CRITICAL): fresh Astra = S, fresh Opus = O

You wrote none of it. **`f6bc-review-brief.md` beside this file holds in full:** what the job does, reading list, what is known, rules, result format. This page says only what is different. The exact head stands in your start message; branch `agent/T-052-f6e-two-points`. The user allowed this pass (D-574, question 64); its goal: `f6e-brief.md`; the builder's report, claims: `f6e-build/`.

- **S:** Astra reviewed F6d at `2250a4c2df6d8f6726d46b54df65d4dc79ce2e03`: FAIL on 578 and 780 (`data/reviews/t052-f6d-astra.json`, probes `f6d-s/`). Your delta is `2250a4c2..<head>` only: about 45 product lines in `db.ts` and `loop.ts`, `f6e.test.ts` and one test in `f6d.test.ts`.
- **O:** no Opus review of F6b to F6e was ever finished. Your subject is `1155aa46..<head>`: tasks 1 to 7 of the older brief, A to E of `f6d-review-brief.md`, and the tasks here. Use the old probes, trust none of their conclusions.

**1. The rows of `f6e-brief.md`** by the old probes, unchanged where they can run: `holds.mts` (578), `b.mts` (780), and the points 781, 782, 753, 570.
**2. `SET CONSTRAINTS ALL IMMEDIATE` in front of COMMIT.** Does the server's limit hold for all work that is put off (constraint triggers, foreign keys that are checked late, a trigger that queues more work), seen from a second connection that really waits? After an error or a cancel: is the row free at once, has it the old value, and does the caller hear the original error? The connection lost during the statement; a refused or late `SET LOCAL` before it; a ROLLBACK that fails; the time over before it, during it and between it and COMMIT; `HttpError` with `commit`; `beforeCommit` that throws. Each time: COMMIT is not sent after a failure, the client is released exactly once, and never as healthy when it is not.
**3. Who else uses `transact`?** Without `transactionTimeoutMs`: not one statement more, no other order, no other error.
**4. The mark as UTC text.** Is it the same moment for every `DateStyle`, `TimeZone` and number of microseconds, also at the end of a year and before 2000? Do pairs with the same moment keep their order, and does every due pair get its turn in one trip around?
**5. The changed older test** (`f6d.test.ts`, first part of 578): does it ask for no less than before? Can the new waiting tests become green without a real wait, or red on a slow computer without a fault?
**6. Your own faults,** at least five, not the builder's: file cache off, each proven loaded by a mark.

**Known, not to be reported again:** the last write of COMMIT itself cannot be limited by the server; erasing is off until F7; the older briefs' lists.
**New ids:** S `F-T-052-810` to `819`, scratch `data/f6e-s/`, database `yaarian_f6es_test`. O `F-T-052-730` to `749`, scratch `data/f6e-o/`, database `yaarian_f6eo_test`. Result `t052.json` there, with a `verdict` at the exact head.
The orchestrator ran the whole server suite, typecheck and lint: do not repeat them. S is a small review: keep it small.
