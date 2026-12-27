# srv5: the lock scan gets faster, and four small gaps in one test file (T-051), no server behaviour

You know the ground from srv4b. New branch `agent/T-051-srv5-scan` from `a047413ee6df01e18464124d84fb4ae6797edd95` (`git switch -c`), the head of #213. Do NOT push to the #213 branch.

**Why:** GitHub's long check of #213 went red (run 52074996883, first attempt): two scan tests hit the 15-second limit (`lock-sites.talk.test.ts:74` 22 s, `lock-sites.aliases.test.ts:100` 16.5 s; on a normal machine 10.7 s and 8.9 s). The machine was slow that time, all files together about 1.25 times; #213 itself does not make the scan slower (measured: 722 ms against 793 ms on `main` for one scan). The margin is too thin, and the scan files take about a third of the whole check.

## Part 1: the scan reads each text once
`src/lock-sites.ts`. A profile of one scan: `stripComments` about 30 %, `sqlStatements` about 40 % (the same texts are read again and again, in one scan and from one planted change to the next). My quick try: both functions remember their result per text (`sqlStatements` per text AND `prepare`), 722 ms -> about 270 to 400 ms, first scan included in neither.
- Both are pure functions of their input: say so in one comment, and prove that no caller changes a returned array or its elements (if one does, give it a copy, or make the type `readonly`).
- `prepare` must be one of a few fixed functions with a stable identity, not a new arrow function per file, or nothing is remembered.
- What is remembered must stay bounded: say how much it can grow in one test file (many planted changes make many texts), measure the memory of the largest one (`lock-sites.pstatic-s5d2.test.ts`) before and after, and choose the simplest bound if it needs one.
- No rule, pattern, message or order of results changes. Proof: for the production files and for at least 200 planted texts of the existing tests, the results before and after are equal (a throw-away script in your scratch), and every `src/lock-sites*.test.ts` stays green and unchanged.
- If the profile shows another cheap win of the same kind, take it; no rewrite of the scanner.
- Do not raise a time limit. Report the time of each `lock-sites*.test.ts` before and after, each on one core.

## Part 2: `src/j5a-together.test.ts` (test file only)
| Finding | What must be true afterwards |
|---|---|
| F-T-051-655 (Opus, `srv4c-o/findings.json`) | A start or a job's close that never settles must not hide the real error behind a bare time-out in 601, 602 and 610, and must not break the cases after it: restore the mocks first, and give the close a limit. |
| F-T-051-660 (Astra, `srv4b-s/findings.json`) | A synchronous failure of `buildApp()` leaves no fake timers, spies or pool for the next case: cleaning up is registered as each thing is taken. |
| F-T-051-661 | 601 goes red when the unused readiness pool is not closed. |
| F-T-051-662 | 610 goes red when the start fails after the held ping. |
Reproductions first, red, from `srv4c-o/` and `srv4b-s/` (`extra.py`, `check.py`; write your own `.mjs` form). Then the repair. The faults of 591, 602, 610 and 601 from srv4b still turn their case red. The file stays short; share one small helper rather than writing the same `finally` three times.

**Two commits**, one per part. About 200 changed lines at most together.

**Checks:** all `src/lock-sites*.test.ts` (run them in 4 to 6 parallel parts, each its own process; not more, the machine is shared), `j5a-together`, `app.test.ts`, `index-shutdown.test.ts`; j5a-together also on one busy core; typecheck; lint. The orchestrator runs the whole server suite.
**Pull request text:** `data/srv5/pr-body.md`, with the time table and the fault table.

**Rules:** scratch `data/srv5/` (make the folder in a command of its own first; `data/orch-srv4` there is mine, leave it); database `yaarian_srv5_test`, dropped at the end by its full name. Commit with your trailer, push only your own branch by name, once, at the end (save by a push after 30 minutes if it takes longer). No install, fetch, container, pull request, push to `main` or force-push; no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no subagents. A dcg block or a refused request: stop, report code and command (D-162 and D-583 edits allowed). Skip `shipctl report`. Leave your scratch until I copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
