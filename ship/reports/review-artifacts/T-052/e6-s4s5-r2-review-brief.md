# Review brief, round 2 (delta): T-052 E6 part 2, S4 and S5 after fix pass 1

You are a fresh reviewer; you did not write this. My message says which slice is yours (S4 or S5), the exact full head, your finding ids, database and
scratch folder. One Opus and one Astra look at each slice, at the same head.

**Read first** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`
(round 2), `docs/lessons.md` Part D. All paths below are in `ship/reports/review-artifacts/T-052/`. Work rules, form of the findings and of the
report: `e6-s1-review-brief.md` from "**Findings:**" on.

**Round 2 means:** the commits of the fix pass against the findings of round 1, and whatever those commits could have broken. The rest of the slice has
passed; do not review it again. A serious fault that you happen to see in the rest is still a finding: say where it comes from.

## S4: the consent step
- Slice base `e154f96b9ea280a0b72c0dc56bebda8e5815f3e8`; round-1 head `fada9b4e725cb9d490c8f169477f31b415619ee1`. Fix order: `e6-s4-fix1-brief.md`.
  Findings: `e6-s4-r1-astra/result.json` (F-T-052-1340 MAJOR, 1341, 1342).
1. Can the step still answer `erased` or `nothing_left` while something of the pair is left, or commit part of its last act? Think of the clock going
   back, forward again, both; of the line; of each place between two statements, also in the batches.
2. The other side: can the new question make a right erasing fail for ever? A row that comes back, or that the step cannot take, but which
   `consentEraseWorkSql` counts. Is `not_due` then a true word, and what does a caller do with it?
3. The cost of the question on a friendship with nothing left, and that it stands inside the time limit.
4. `consentEraseWorkSql` with its new inner name: every user of it, and other aliases.
5. The test helper for two waiting connections: does it hold what it says, can it now wait for ever, and does each older test still mean the same?
6. Three faults of your own.

## S5: the call step
- Slice base `cf570e02fc68e355734e899a37ab659db66f7bc6`; round-1 head `938cfa68522051c42415e83771f3d740f80777a6`. Fix order: `e6-s5-fix1-brief.md`.
  Findings: `e6-s5-r1-astra/result.json` (F-T-052-1380 MAJOR; 1381 and 1382 stay open on purpose, small).
1. The rule and its test are the ones of the later slice S6c, word for word: check that (`a355809168a9d0f0adf8c6f4154e7d36acfcdecf`, two files), and that
   the first review of S6c (`e6-s6c-r1-opus/`, `e6-s6c-r2-opus/`) looked at them.
2. Does the rule refuse every wrong use that round 1 showed (report route, call read, another job, another name), and nothing that is right? Ways round
   it that a person could write by accident: a re-export, a namespace import, the raw key in SQL.
3. Nothing else changed since round 1.
4. **Opus only:** the second reviewer of round 1 left these parts out. Do them: the three calls routes (token, read, action) give the same answer AND
   take the same time for an old call, an erased call and an id that never was, for the caller, the other person and a stranger; what a person who
   blocked or was blocked could conclude from a call that is gone; whether any log line names something it must not. The first Opus has measured the
   times once (`e6-s5-r1-opus/`, report point 7, `time.probe.ts`): use its probe if it is sound.
5. Two faults of your own.

**Run:** the changed test files, `src/safety/erase`, `src/lock-sites*.test.ts`, typecheck, lint. At most 2 workers; I run the whole suite myself.
