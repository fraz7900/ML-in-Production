# Delta review of F7d: the independent erasing tests, last small repair (T-052), tests only

You wrote none of it. The review before yours was a fresh Opus at `ebaf8a8379ad046a6f879818a087c012a7f0b7dd`: FAIL for one reason, F-T-052-870 (two guard tests went red because the fixtures stood in a file they read), and two MINOR findings 871 and 872 (`f7c-o/t052.json` beside this file, with `f7c-o/REPLAY.md`). It found no fault in the product.

**Head to review:** `d745d88b0d4e817358b5fcbd820ce3fb3671dc33` (branch `agent/T-052-f7-independent`). Its parent `62ca80393860767afb280dc6f32636f7fe97068c` holds two merges by the orchestrator that brought the branch onto `main` `964d5afd8f69f2d0c2f48efc17614e93af018846`. The whole slice against `main` is two new files in `projects/yaarian/services/backend/src/safety/erase/`: `f7-story.test.ts` (425 lines) and `f7-clock.test.ts` (363 lines). This is a correctness review of our own app's tests.

**Why it matters:** the erasing job stays off until these tests are green AND honest. A test that is green although the promise is broken is the worst fault you can find.

**What was asked:** `f7d-brief.md`. What the builder says, with its fault table: `f7d-build/pr-body.md` (claims, not proof).

**Do**
1. `git diff --stat 964d5afd HEAD` shows only the two files: no product code, no older test.
2. 870: compare the text of the moved fixtures and both cases 8 with `ebaf8a83` (`test-f7-story.ts`, `f7-pairs.test.ts`). Did a case, an expected answer or a check get lost or weaker? Count the cases before and after. Are `ended.test.ts` and `f6b-hold.test.ts` green and unchanged?
3. 871: the two block cases of case 1 now store a language or an interest straight into the row, because no question of today carries one. Is that a state the product can have, and does a last update that forgets one of the two columns turn F7 red?
4. 872: the stuck chat of case 7 now has a due chat before and one behind it. Does the test prove its point whichever is taken first?
5. Two faults of your own in the product, none already used (`f7-build/`, `f7b-build/`, `f7-o/faults.mjs`, `f7c-build/prove.mjs`, `f7c-o/run-faults.mjs`, `f7d-build/faults.mjs`), one by one, module cache off (`--no-fsModuleCache`), each proven loaded and restored in a `finally`.
6. The WHOLE folder `src/safety/erase/` and `src/lock-sites.test.ts` once green, split so that no run is longer than about a minute; typecheck; lint.
If the PRODUCT is wrong somewhere, say so: that is the best result.

**New ids:** `F-T-052-873` to `879`. Scratch `data/f7d-o/` (make the folder in a command of its own before the first log goes there); database `yaarian_f7do_test`. One result file `t052.json`: `verdict`, `summary`, `findings` (id, severity, class, status, file, line, title, evidence with the cause tag, test, `decision` null), as in `f5b-review-brief.md`; 870, 871 and 872 with one line each in the summary; a short `REPLAY.md`. Save as you go.

**Rules:** first step after the "go": `git switch --detach d745d88b0d4e817358b5fcbd820ce3fb3671dc33`, then check `git rev-parse HEAD`. Two old untracked files in the app folder (`a7c-check.tmp`, `EraseFailedScreen.tsx`) are not yours: leave them; if typecheck or lint complains about exactly those two, say so and go on. Own database on 127.0.0.1, dropped by you by its full name; end no connection or process of others; one worker. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no install, fetch, container, pull request, commit or push; no subagents. A dcg block or a refused request: stop, report code and command (own scratch edits with the Edit tool: D-583); do not run the same thing in another form. Leave your scratch until the orchestrator has copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
