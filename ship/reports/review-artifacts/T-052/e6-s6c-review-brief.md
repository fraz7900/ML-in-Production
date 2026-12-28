# Review brief: T-052 E6 part 2, S6c (guards that the reviews asked for)

You are a fresh reviewer; you did not write this. My message names the exact full head, the base, your finding ids, databases and scratch folder.

**Read first** (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D;
`e6-s6c-brief.md` (what was asked, eleven rows with their findings); the findings themselves in `data/reviews/` or the evidence folders the
brief names; `e6-s6c-build/pr-body.md` last.

**What it is.** Mostly tests. The product code changes in two places: `eraseCallStep` tries once more with a single call after the time ran out
(F-T-052-1360), and the lock scan gets one rule (F-T-052-1361). One README sentence for staff.

## Try to break these
1. **The second try.** Every way through the loop: `57014` first, then `55P03`, `40P01`, `57014`, another error, the room cases, a pair that is
   no longer due; two servers at once; a stop between the tries. Can it delete something twice, loop for ever, hide an error, or answer a word
   that is not true? Is the longest time of one call what the comment says? Does a pair with thousands of heavy calls make progress?
2. **Does each test hold what its finding says?** For every row plant a fault of your OWN, not the one in the builder's table: a different way
   to break the same property. A row whose test stays green is a finding.
3. **Tests that can fail for nothing.** Times of 0.4 s, 0.6 s and 30 ms against a limit of one second: how much slower may the machine be before
   a right program is red? Triggers, functions and sequences left behind after a failed test; order of tests; the same file twice.
4. **The scan rule:** ways round it that a person could write by accident (another import name, a re-export, the raw key in SQL elsewhere).
   Does it refuse something that is right?
5. **The README sentence:** true in every word? The handle after the erasing, the linked code, blocks, and who may do it.
6. No older assertion is weaker than before; nothing else of the product changes.

**Run:** the changed test files, `src/safety`, `src/staff`, `src/lock-sites*.test.ts`, `src/t2-old-calls.test.ts`, typecheck, lint. I run the
whole suite myself.

**Findings, form of the report, work rules:** as in `e6-s1-review-brief.md` from "**Findings:**" on.
