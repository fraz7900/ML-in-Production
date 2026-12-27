# Review of F7: the independent tests of the erasing job (T-052), tests only: fresh Opus = O, fresh Astra = S

You wrote none of it. Base `b7ad045f8461a63cf2d5a1bc76cc241a73854a31` (the joined tree; a fresh Astra has given it PASS for all six tasks), head `b73733e8533d249c0caef0c2df633a5a543c33b6` (two commits). The difference is two new test files, 684 lines: `services/backend/src/safety/erase/f7-story.test.ts` and `f7-clock.test.ts`. This is a correctness review of our own app's tests.

**Why it matters:** the erasing job stays off until these tests are green AND honest. A test that is green although the promise is broken is the worst fault you can find here.

**Read:** PROJECT.md; `docs/lessons.md` Part D; `f7-brief.md` (what the tests had to show); `e6-design.md` revision 3a, sections 1 to 4 and the F7 lines; the backend README, the part about erasing. The author's table with ten planted faults is `f7-build/pr-body.md`: claims, not proof. The second commit moves the whole stored history of a chat back together with its end (`f7b-build/pr-body.md`), because the first version moved only one of two stored end times.

**Do**
1. Only the two files differ from the base; no product code, no older test.
2. For each of the ten cases of the brief: does the test say what the design says, with fixed expected answers? What part of the case is missing, or only looks tested (a loop over an empty list, a check that cannot fail, a state that the fixture did not really reach)?
3. Fixtures: moving stored times back must give the state that real waiting gives (every column that would have moved, the stored line, the 48 hours). A state that the product can never have proves nothing.
4. The races (cases 4 and 5): is the overlap really seen? Can they fail without a fault on a slow machine, or pass without an overlap?
5. Four faults of your own, NOT the author's ten, one by one, module cache off, each proven loaded and restored. Choose the promises that would hurt most: erased too early; never erased; a block told from a deletion; a suspended person's chat lost. If a fault stays green in both files, look whether another test in `src/safety/erase/` catches it, and say so.
6. The two files once green, typecheck and lint.
If the PRODUCT is wrong somewhere, say so: that is the best result.

**New ids:** `F-T-052-850` to `859`; for S; `860` to `869` for O. Scratch `data/f7-s/` or `data/f7-o/`; db `yaarian_f7s_test` or `yaarian_f7o_test`. Result files `t048.json`, `t051.json`, `t052.json`, `t053.json`, `t054.json`, `t055.json` with a `verdict` at the exact head; findings stand in `t052.json`; the other five only say, in one sentence, whether this commit touches the task. `decision` stays null; a short `REPLAY.md`. Save as you go. Rubric and result format: `f5b-review-brief.md` beside this file.
**Rules:** own database on 127.0.0.1 dropped by you by its full name; end no connection or process of others; no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no install, fetch, container, pull request, commit or push; no subagents. S only: asking for escalated permission is the normal way out of your sandbox. A dcg block or a refused request: stop, report code and command (own scratch edits by the Edit tool: D-583). Leave your scratch until I have copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
