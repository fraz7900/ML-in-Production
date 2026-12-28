# Review of T-052 E6 part 2, slice S1, after the narrow pass (delta)

You are a fresh reviewer; you did not write this and did not review an earlier round. CRITICAL slice (`safety/**`): one Opus and one Astra
at the same head.

- **Head** `3d222b2a0163f5b3285c9e398f83dc91840ee349`, round-2 head `e85fae779c538dcc113a0a72e092ad4c4da52215`, base
  `27f2f4440073a7f1bb05e019b8bc930d3cbaa705`, branch `agent/T-052-s1-map`.
- **To review:** `git diff e85fae779c538dcc113a0a72e092ad4c4da52215 3d222b2a0163f5b3285c9e398f83dc91840ee349`: one file, `map.test.ts`, two
  commits (`37ff277b` failing tests, `3d222b2a` the repair).
- **What it is:** `safety/erase/map.ts` lists every table, column, foreign key and index expression with what becomes of it when an
  account is erased; `map.test.ts` compares it with a freshly migrated database. It erases nothing. S2 to S6 rely on it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Part D,
`docs/review-protocol.md`; in `ship/reports/review-artifacts/T-052/`: `e6-s1-review-brief.md` (what S1 is, and the **rules of work**, which
hold unchanged), `e6-s1-fix2-brief.md` (what this pass had to do and how). Round 2: `data/reviews/t052-s1r2-*.json`, if you need the wording
of a finding; the evidence is in `e6-s1-r2-astra/` and `e6-s1-r2-opus/`.

**Settled, not to be opened again:** everything the round-2 brief calls settled; the map's own decisions, which both reviewers judged right.

**Your work**
1. 930 (= 1030), 1050, 1031, 1034, 1033, 1051, 1032: fixed, not fixed, or fixed with a new fault.
2. **930 by your own attempts.** A migration that puts a table, partitioned or foreign table, view, materialized view, sequence or schema
   outside the suite's own schema must be refused with a message that names it. Try ways that the builder's seven cases do not have. A
   deliberate attack on the guard is not the point: somebody in good faith is.
3. **The guard may not lie the other way.** It reads own, second connection, own. Other suites make and drop schemas in the same database
   at the same moment: can it turn red without a fault, or hang (locks between the long transaction and another suite, both connections of
   a pool of 2 in use)? Does it stay green when run beside `f6b-hold.test.ts` and others, at least ten times?
4. **Does it run what the server runs?** All migrations in one transaction and with `search_path` set by `set_config`: is there a migration
   today, or an ordinary one of the next months (a new index, a check, a column on `accounts` or `reports`), that is fine on the server and
   refused here with a message that does not help?
5. The order of the steps (`eraseOrder`) against `e6-design.md` section 6: is it the order in which the steps will really run?
6. `37ff277b` to `3d222b2a`: were cases or assertions taken out or made weaker? Nothing may stay in the database after a run.

**Faults:** at least three of your own, one at a time, loaded for certain (`--no-fsModuleCache`; a red shows an AssertionError or the
guard's message, and a count of tests).
**Checks:** `src/safety/**`, `src/lock-sites*.test.ts`, `src/accept-marker.test.ts`, `src/email-confirmed-at.test.ts`, typecheck, lint;
Vitest from `projects/yaarian/services/backend`, at most 2 workers, `YAARIAN_DB_TESTS` never `0`. The whole server suite is run by me.
**Findings:** ids, scratch folder and database as my message says; severity by the rubric (MAJOR needs a saved reproduction AND a broken
acceptance point or documented behaviour). JSON as in the earlier rounds, `decision` null, in your scratch.

**First** a read-back in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know), then stop
and wait for my go.
**Finish with:** PASS or FAIL, one line for each finding above, new findings, your faults, the commands with results, what you did not check.
