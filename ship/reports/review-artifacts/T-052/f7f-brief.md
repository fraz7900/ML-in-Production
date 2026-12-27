# F7f: a retry must not throw away an answer, and two gaps (T-052), tests only

Branch `agent/T-052-f7-independent`, start `f83d26758142630397f90f84ed219a2e63260e02`. The Astra review says FAIL with one MAJOR and two MINOR findings (`f7-s/t052.json`, `f7-s/REPLAY.md`, `f7-s/coverage.md` beside this file). No fault in the product. The orchestrator read case 5 and agrees with 850.

| Finding | What must be true afterwards |
|---|---|
| **F-T-052-850 (MAJOR)** | Case 5: every report that was sent has its answer AND the stored rows checked before the attempt may end with `return false`, whether or not the overlap was seen to the end. "erase" first: as soon as the round is held, the report must be refused, no row stored and the chat still intact, also when the 250 ms ran out meanwhile. "report" first: accepted means exactly one stored row with its text and time, also in an attempt without overlap. Proving the overlap stays a separate condition for the attempt to count; three misses still end red. |
| Same pattern | Read all other uses of `observeOverlap` (case 4 "before", "during", "after"): does any `return false` throw away an answer or a state of the product that was never checked? Repair it the same way, or say in one line per case why not. |
| **F-T-052-851** | The open chat that later serves as the expected answer is itself checked first: status 200, both messages with their ids and texts in the right order, before it is used again. Cases 1 (D's view), 2 and 9. One small helper, used everywhere. |
| **F-T-052-852** | Case 1 also has an old call that L made to D, so that a call report whose time limit is taken from the caller instead of the reported person turns red. Both directions in the same chat if the product allows two ended calls; otherwise one direction for some of the endings, so that both D positions of "D deletes" meet it. |
| Extra, cheap | Case 1 at 47 hours: the copied time of the report equals the message's own time, not only "some time" (noted by both reviewers as a limit). |

**First step:** the reviewer's own faults on today's text, before any repair: `lost.raw`, `truncated`, `caller` of `f7-s/replay.mjs` are GREEN today (that is the fault of the tests); keep the log. After the repair each must be RED, with the test files unchanged by the fault script. Then once more, all red as before: `early`, `never`, `suspension` of the same file, and `n2` of `f7d-o/faults.mjs`. And one of your own for the "report" order: the first report answers 204 without a stored row in an attempt whose overlap is missed.
Copy the scripts into your scratch and change only paths and the database name. One by one, module cache off, proven loaded, restored in a `finally` with a byte check.

**Limits:** only `f7-story.test.ts` and `f7-clock.test.ts`; no product code, no older test, no new file; no existing expectation becomes weaker; about 60 changed lines. The run time of the two files must not grow by more than a few seconds.
**Checks:** the two F7 files three times, once more on one busy core; `ended.test.ts`, `f6b-hold.test.ts` and `src/lock-sites.test.ts` once; typecheck; lint. The orchestrator runs the whole folder.
**Pull request text:** `data/f7f/pr-body.md`, from `f7e-build/pr-body.md`, with the new checks and the fault table.

**Rules:** as before: scratch `data/f7f/` (make the folder in a command of its own first); database `yaarian_f7_test`, dropped at the end; one worker. Commit with your trailer, push only your own branch by name, once. No install, fetch, container, pull request, push to `main` or force-push; no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no subagents. A dcg block or a refused request: stop, report code and command (D-162, D-583 edits allowed). Skip `shipctl report`. Leave your scratch until I copied it.
