# Delta review of F7e: one more check in case 1 (T-052), tests only, very small

You wrote none of it. A fresh Opus gave `d745d88b0d4e817358b5fcbd820ce3fb3671dc33` a PASS with one MINOR finding, F-T-052-873: no test noticed when erasing a chat also empties the copy that an already stored report has kept (`f7d-o/t052.json`, `f7d-o/REPLAY.md` beside this file). You review the one commit that closes it.

**Head to review:** `f83d26758142630397f90f84ed219a2e63260e02` (branch `agent/T-052-f7-independent`), parent `d745d88b`. One file, `projects/yaarian/services/backend/src/safety/erase/f7-story.test.ts`, +14 -1. The whole slice against `main` `964d5afd8f69f2d0c2f48efc17614e93af018846` is this file and `f7-clock.test.ts`. This is a correctness review of our own app's tests.

**What was asked:** `f7e-brief.md`. What the builder says: `f7e-build/pr-body.md` (claims, not proof).

**Do**
1. Only that one file differs from `d745d88b`; no other expectation changed (also the small rename to `bothReport`).
2. 873: is it closed? Does the check fail when there is no report row, when the text is gone, when the time is gone or changed? Is the way the time is compared right (the fixture moves it back by 26 hours between 47 and 73), also for D's own report in the two block cases? Can it be red without a fault (time zone, order of the rows)?
3. Replay fault `n2` of `f7d-o/faults.mjs`, and one of your own that changes the stored copy without emptying it (for example another text). One by one, module cache off (`--no-fsModuleCache`), each proven loaded and restored in a `finally`.
4. The two F7 files once green, typecheck, lint. The orchestrator runs the rest of the folder and the lock scan at this head.

**New ids:** `F-T-052-874` to `879`. Scratch `data/f7e-o/` (make the folder in a command of its own before the first log goes there); database `yaarian_f7eo_test`. One result file `t052.json`: `head`, `base`, `verdict`, `summary`, `findings` (id, severity, class, status, file, line, title, evidence with the cause tag, test, `decision` null), as in `f5b-review-brief.md`; 873 with one line in the summary; a short `REPLAY.md`.

**Rules:** first step after the "go": `git switch --detach f83d26758142630397f90f84ed219a2e63260e02`, then check `git rev-parse HEAD`. Two old untracked files in the app folder (`a7c-check.tmp`, `EraseFailedScreen.tsx`) are not yours: leave them; if typecheck or lint complains about exactly those two, say so and go on. Own database on 127.0.0.1, dropped by you by its full name; end no connection or process of others; one worker. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no install, fetch, container, pull request, commit or push; no subagents. A dcg block or a refused request: stop, report code and command (own scratch edits with the Edit tool: D-583); do not run the same thing in another form. Leave your scratch until the orchestrator has copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
