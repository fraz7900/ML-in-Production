# Review of F7: the independent tests of the erasing job (T-052), tests only: fresh Astra = S

You wrote none of it. Base `main` `964d5afd8f69f2d0c2f48efc17614e93af018846`, head `f83d26758142630397f90f84ed219a2e63260e02` (branch `agent/T-052-f7-independent`). The difference is two new test files, 801 lines, in `projects/yaarian/services/backend/src/safety/erase/`: `f7-story.test.ts` (438) and `f7-clock.test.ts` (363). This is a correctness review of our own app's tests.

**Why it matters:** the erasing job (it deletes ended chats after 48 hours) stays off until these tests are green AND honest. A test that is green although the promise is broken is the worst fault you can find here.

**Read:** PROJECT.md; `docs/project-map.md`; `docs/lessons.md` Part D; `f7-brief.md` (what the tests had to show); `e6-design.md` revision 3a, sections 1 to 4 and the F7 lines; the backend README, the part about erasing. The author's cases and planted faults: `f7e-build/pr-body.md`: claims, not proof. All of these except the first three stand beside this file in the main checkout; read them there, write nothing there.

**Do**
1. Only the two files differ from the base; no product code, no older test.
2. For each of the ten cases of the brief: does the test say what the design says, with fixed expected answers? What part of the case is missing, or only looks tested (a loop over an empty list, a check that cannot fail, a state that the fixture did not really reach)?
3. Fixtures: moving stored times back must give the state that real waiting gives (every column that would have moved, the stored line, the 48 hours).
4. The races (cases 4 and 5): is the overlap really seen? Can they fail without a fault on a slow machine, or pass without an overlap? Case 5 tries again up to three times when the short limit of the fixture ran out: can that hide a real failure?
5. Four faults of your own, none of the author's, one by one, module cache off (`--no-fsModuleCache`), each proven loaded and restored. Choose the promises that would hurt most: erased too early; never erased; a block told from a deletion; a suspended person's chat lost. If a fault stays green in both files, look whether another test in `src/safety/erase/` catches it, and say so.
6. The two files once green, typecheck and lint. The orchestrator ran the whole erase folder and the lock scan at this head: 156 passed.
If the PRODUCT is wrong somewhere, say so: that is the best result.

**New ids:** `F-T-052-850` to `859`. Scratch `data/f7-s/` (make the folder in a command of its own before the first log goes there); database `yaarian_f7s_test`; one worker. One result file `t052.json` with `head`, `base`, `verdict`, `summary` and `findings` (id, severity, class, status, file, line, title, evidence with the cause tag, test, `decision` null); a short `REPLAY.md`. Save as you go. Rubric and result format: `f5b-review-brief.md` beside this file.

**Rules:** first step after the "go": `git switch --detach f83d26758142630397f90f84ed219a2e63260e02`, then check `git rev-parse HEAD`. Own database on 127.0.0.1, dropped by you by its full name; end no connection or process of others; no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no install, fetch, container, pull request, commit or push; no subagents. Asking for escalated permission is the normal way out of your sandbox. A dcg block or a refused request: stop, report code and command (own scratch edits by the Edit tool: D-583). Leave your scratch until the orchestrator has copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
