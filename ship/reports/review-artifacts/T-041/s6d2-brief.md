# T-041 S6d2: a practice call against the real LiveKit, and the connections measured

**Read:** `ship/reports/review-artifacts/T-041/t041-s6-design.md` sections 9 ("Pools"), 11 (last sentence of the S6d1 paragraph; row 15 of the table), 13 row S6d2; D-422 in `ship/decisions.md`; `scripts/e2e-consent-call.ts`; the comment on the pools in `services/backend/src/app.ts`; how S5c1 measured (its test 13, `pr-t041-s5c1-body.md` if it exists).

**Branch:** new `agent/T-041-s6d2-real-livekit` from `2d2ae30b`, same folder. S6e2 (30 shown a day) comes from another builder; it is not needed here.

1. **`scripts/e2e-practice-call.ts`**, in the style of its neighbour and added to `test:e2e`: ask, yes, both tokens, both joined in the local LiveKit (the same stack that `test:e2e` already uses; start or change no container), hang-up; then ask and "not now". Practice calls are switched on only in the script's own database, never by default.
2. **The connections, measured once with everything running** (not a test in CI: a script or probe in your scratch, the numbers in the text): the requests' pool (10) and the maintenance pool (3) while at the same time run: ten people asking the same person, yeses, "not now", friends' rings, joins with their checks, the must-end loop, both sweeps, the deletion, closings. Real sockets if cheap. Report for each pool: the highest number in use, the longest wait for a connection, any request or join check that failed or stayed undecided; the same with one database connection made slow (200 ms for each statement). **No load on the computer beyond what 50 simulated people need; nothing runs beside another agent's full suite.**
   Then one recommendation: do 10 and 3 stay, or does the maintenance pool get more, or do the join checks and the must-end loop get connections of their own? I decide; change no pool size.
3. **README** of the backend: practice calls in one short section for an operator: how they are switched on and off (SQL), what must hold before (a list by title: section 11), the settings, what each log word means, what to do before a rollback.

About 150 lines without the README; past 230 tell me. CRITICAL paths are only read. Checks, commands (**no heredoc, no `sed`**, no variable in a redirect), text (`data/pr-t041-s6d2-body.md`) and finish as before; `test:e2e` whole at the end; no full backend suite if no server code changed.
