# Review of T-052 E6 part 2, slice S2a: a report keeps four facts of the call (round 1)

You are a fresh reviewer; you did not write this. CRITICAL slice (`safety/**`, with a migration): one Opus and one Astra at the same head.

- **Head** `261365b040b1d190336c1ce281785406534dbad4`, branch `agent/T-052-s2a-call-facts`. It stands on slice S1
  (`3d222b2a0163f5b3285c9e398f83dc91840ee349`), which has its own reviews.
- **Your diff is S2a alone:** `git diff 3d222b2a0163f5b3285c9e398f83dc91840ee349 261365b040b1d190336c1ce281785406534dbad4`: 10 files, 150
  added lines, 96 of them one new test file.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Part D,
`docs/review-protocol.md`; in `ship/reports/review-artifacts/T-052/`: `e6-s2-brief.md`, section "S2a" (what was asked; S2b is not here),
`e6-design.md` sections 5 and 6, `e6-s2a-build/pr.md` (what the builder says; do not believe it, check it).

**What it does.** Friend calls will be erased later. A report about a call therefore keeps its own copy of kind, time, answered and caller,
as a report about a message keeps its text. The staff screen reads the copy and no longer the call. Nothing is erased by this slice.

**Decided already:** columns may be empty, but only all four together; a report from before the migration whose call is gone shows "not
stored" as today; the changed fixtures in `staff/report.test.ts`, `staff/rest.test.ts`, `staff/read-shape.test.ts`,
`staff/store-migration.test.ts` and `report-evidence-migration.test.ts` were approved, provided that no assertion got weaker: check that.

**Look hardest at**
1. **Does staff see the same as before while the call row is there?** The facts are now those of the moment of the report. A call that is
   reported while it rings and is accepted a moment later was "answered" on the screen and is now "not answered" for ever. Can that
   happen through the real routes (all three kinds of call), and does it mislead the decision? Say what you would do: leave it as "the
   moment of the report", or something small. It is a finding by the rubric only if a documented behaviour or an acceptance point breaks.
2. **The migration on a server that runs.** Which locks, for how long, on `reports` and `calls`, with rows in them. A report that the OLD
   server writes between the migration and its own restart: does it fail, or does it stay without facts? What does staff see then?
3. **The check** (all four or none, only with a `call_id`, caller is reporter or target): can a report that is right today be refused by
   it, on the route or in the back-fill? Think of closed accounts, of reports about a call between accounts of the same phone, of a
   caller id that is neither, of `kind` values that `calls` allows.
4. **The time** travels as text from the database and back. Is it exact to the microsecond, with any time zone and `DateStyle` of the
   connection? The same on the staff side.
5. **The route:** the replies and refusals are the same as before in every state (stranger, wrong call, ended and erased friendship, a call
   of another pair); no fact of a call that the reporter may not name can come out through an error or a time.
6. **Privacy:** the four columns appear in no reply to an app, no push and no log; the map entries are right, with their statistics word;
   the report's own end (30 days, `preserved`) takes the copy along.
7. **What still reads `calls` for a report?** Other places (export, closing a report, `staff/truth`, counting) that will go wrong when the
   call is erased: pre-existing or new, name them for the later slices.

**Faults:** at least three of your own, one at a time, loaded for certain (`--no-fsModuleCache`; a red shows an AssertionError and a count of
tests). Not the three of the pull request text.
**Checks:** `src/safety/**`, `src/staff/**`, `src/report*`, every test whose name holds "migration", `src/lock-sites*.test.ts`, typecheck,
lint. Vitest from `projects/yaarian/services/backend`, at most 2 workers. The whole server suite is run by me.

**Findings, rules of work, read-back and form of the report:** as in `e6-s1-review-brief.md` beside this file, from "**Findings:**" to the
end. Ids, scratch folder and database as my message says. First the read-back in five lines, then stop and wait for my go.
