# Review of T-052 E6 part 2, slice S1, after its last narrow repair (delta)

You are a fresh reviewer; you did not write this and did not review an earlier round. CRITICAL slice (`safety/**`): one Opus and one Astra
at the same head. Decision D-594: this was the last repair; if a serious finding is left, the slice stops and the human decides. That is no
reason to be milder or stricter: use the rubric.

- **Head** `997675bb9a956f23bce69dc1532e12d3e8bf08cb`, head of the round before `3d222b2a0163f5b3285c9e398f83dc91840ee349`, base
  `27f2f4440073a7f1bb05e019b8bc930d3cbaa705`, branch `agent/T-052-s1-map`.
- **To review:** `git diff 3d222b2a0163f5b3285c9e398f83dc91840ee349 997675bb9a956f23bce69dc1532e12d3e8bf08cb`: `map.test.ts` and
  `src/test-db.ts`, 125 lines added, 32 out; two commits (`9497e7d2` failing tests, `997675bb` the repair).
- **What it is:** `safety/erase/map.ts` lists every table, column, foreign key and index expression with what becomes of it when an
  account is erased; `map.test.ts` compares it with a freshly migrated database, and a "guard" refuses a migration that makes something
  outside the schema that the map is compared with. It erases nothing. S2 to S6 rely on it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Part D,
`docs/review-protocol.md`; in `ship/reports/review-artifacts/T-052/`: `e6-s1-review-brief.md` (what S1 is, and the **rules of work**, which
hold unchanged), `e6-s1-fix3-brief.md` (what this pass had to do and how), `e6-s1-r3-opus/` (the evidence of 1070 to 1074; findings in
`data/reviews/t052-s1r3-opus.json`), `e6-s1-fix3/pr.md` (the pull request's text) and `faults-final.log` beside it.

**Settled, not to be opened again:** everything the round-2 brief (`e6-s1-r2-review-brief.md`) calls settled, the size of the slice among it;
the map's own decisions; a database of its own for the guard; that a temporary table must be gone at the end; the limits that `pr.md` states
(functions, types, extensions, roles; one transaction for all files), as long as they are stated truly.

**Your work**
1. 1070, 1071, 1072, 1073, 1074: fixed, not fixed, or fixed with a new fault. For 1070 make the reproduction of round 3 yourself, and
   forms the builder does not have. Somebody in good faith writes the migration; an attack on the guard is not the point.
2. **Can the guard now lie in either direction?** Green although something was made outside; red without a fault. Look at: a guard database
   left dirty by a run that was killed or by a migration that commits (is the message enough to get out of it?); two runs at once on one
   test database and on two; a run beside other suites that make and drop schemas; the advisory lock (held too long, never released, a
   hook's time limit while another run waits); a first run on a machine where the guard database does not exist, as on GitHub; two runs
   that both make it at the same moment.
3. **`test-db.ts`** is used by every database test. Does `testDatabaseUrl()` without a name do exactly what it did? Can a given name reach
   a database that is no test database?
4. Do the new cases leave anything in the ordinary test database, also when one of them fails halfway? Could what they save there for a
   moment turn another suite red?
5. `pr.md`: is every sentence true?
6. `9497e7d2` to `997675bb`, and `3d222b2a` to head: were cases or assertions taken out or made weaker? The `COMMIT` case changed after the
   red commit: is the reason right, and does it still hold the rule?

**Faults:** at least three of your own, one at a time, loaded for certain (`--no-fsModuleCache`; a red shows an AssertionError or the
guard's message, and a count of tests).
**Checks:** `src/safety/**`, `src/lock-sites*.test.ts`, `src/test-db*.test.ts`, `src/accept-marker.test.ts`,
`src/email-confirmed-at.test.ts`, typecheck, lint; Vitest from `projects/yaarian/services/backend`, at most 2 workers, `YAARIAN_DB_TESTS`
never `0`. The whole server suite is run by me.
**Databases:** your own test database as my message says, and the guard's beside it (`…_guard_test`): at the end drop both, by full name,
nobody else's. `DROP DATABASE` can take minutes here (it waits for a checkpoint): one drop, wait for it, end nobody's connection.
**Findings:** ids, scratch folder and database as my message says; severity by the rubric (MAJOR needs a saved reproduction AND a broken
acceptance point or documented behaviour). JSON as in the earlier rounds, `decision` null, in your scratch.

**First** a read-back in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know), then stop
and wait for my go.
**Finish with:** PASS or FAIL, one line for each finding above, new findings, your answers to 2 to 6, your faults, the commands with results,
what you did not check.
