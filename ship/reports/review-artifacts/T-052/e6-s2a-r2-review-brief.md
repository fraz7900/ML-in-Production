# Review of T-052 E6 part 2, slice S2a, after fix pass 1 (round 2)

You are a fresh reviewer; you did not write this and reviewed no earlier round. CRITICAL slice (`safety/**`, with a migration): one Opus and
one Astra at the same head. For Opus this is a delta review; for Astra it is the first look, so Astra reviews the whole slice.

- **Head** `4a271561ee249080401f25be70235ce1a3e04e5a`, branch `agent/T-052-s2a2-call-facts`. It stands on slice S1
  (`997675bb9a956f23bce69dc1532e12d3e8bf08cb`), which has its own reviews and is not yours.
- **The slice alone:** `git diff 997675bb9a956f23bce69dc1532e12d3e8bf08cb 4a271561ee249080401f25be70235ce1a3e04e5a`: 10 files, 268 lines added,
  24 out, 193 of them one test file.
- **The fix pass alone:** `git diff 261365b040b1d190336c1ce281785406534dbad4 878adc537a02cd0ec9a6e6b07e93ba0d743c260f` (three files). What
  comes after it is the merge of S1's repair.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Part D,
`docs/review-protocol.md`; in `ship/reports/review-artifacts/T-052/`: `e6-s2-brief.md`, section "S2a", `e6-design.md` sections 5 and 6,
`e6-s2a-review-brief.md` (round 1: its questions 2 to 7 hold for Astra in full), `e6-s2a-r1-opus/` with `data/reviews/t052-s2ar1-opus.json`
(the findings 1170, 1171, 1172), `e6-s2a-fix1-brief.md` (what the pass had to do), `e6-s2a-fix1/pr.md` (what the builder says; check it).

**What it does now.** Friend calls will be erased later. A report about a call keeps a copy of kind, time, answered and caller. The copy is
made at the report and written again by a trigger when the call's row is deleted. The staff screen reads the call while its row is there,
else the copy, all four facts from one place in one statement. Nothing is erased by this slice.

**Decided already:** all of round 1's list; the trigger; no back-fill (a report without a copy gets one when its call goes); an index on
`reports(call_id)`; the size of the slice; a report that is still under way while its call is accepted AND deleted may keep "not answered"
(no code can delete a call that young; it is written in `pr.md`).

**Your work**
1. 1170, 1171, 1172: fixed, not fixed, or fixed with a new fault. For 1170 through the real routes: report while it rings, accept, end,
   then the call's row goes; what staff see at every step, for all three kinds of call and with either of the two as the reporter.
2. **The trigger.** Can it ever stop or change a deletion that succeeds today (closing an account, replacing one, the test clean-ups, the
   later erasing steps, a cascade)? Can it write a wrong copy: several reports on one call, reports in both directions, a closed or a
   preserved report, a report whose reporter's or target's account has been closed, a call of other people? Does it change anything on a
   report beside the four columns (its dates, its end)?
3. **Locks.** The trigger writes `reports` while the call's row is held. Look for a transaction that holds a report's row or a lock on
   `reports` and then waits for a call, a pair key or an account that the deleting side holds. The builder found none by reading. The
   migration takes `reports` first and `calls` second: is there anybody who does it the other way round, and what does he meet?
4. **The migration on a server that runs**, with rows: which locks, how long; what an old server does between the migration and its restart.
5. **The screen.** One statement, no mixture; a report whose call was never stored; a call id that is not in `calls` and has no copy; are
   time and "answered" the same to the microsecond before and after the deletion?
6. The map's entries and their statistics word; nothing of the copy in an answer to an app, a push or a log.
7. `261365b0` to head: were cases or assertions taken out or made weaker? The test of the back-fill is replaced (approved).

**Faults:** at least three of your own, one at a time, loaded for certain (`--no-fsModuleCache`; a red shows an AssertionError and a count of
tests). Not the eleven of the builder's table.
**Checks:** `src/safety/**`, `src/staff/**`, `src/report*`, every test whose name holds "migration", `src/lock-sites*.test.ts`, typecheck,
lint. Vitest from `projects/yaarian/services/backend`, at most 2 workers. The whole server suite is run by me.
**Databases:** your own test database as my message says, and the guard's beside it (`…_guard_test`): at the end drop both by full name.
`DROP DATABASE` can take minutes here (it waits for a checkpoint): one drop, wait for it, end nobody's connection.

**Findings, rules of work, read-back and form of the report:** as in `e6-s1-review-brief.md` beside this file, from "**Findings:**" to the
end. Ids, scratch folder and database as my message says. First the read-back in five lines, then stop and wait for my go.
