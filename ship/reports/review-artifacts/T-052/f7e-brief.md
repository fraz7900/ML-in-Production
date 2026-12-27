# F7e: one more check in case 1 (T-052), tests only

Branch `agent/T-052-f7-independent`, start `d745d88b0d4e817358b5fcbd820ce3fb3671dc33` (your F7d). The fresh Opus says PASS: 870, 871 and 872 closed, no fault in the product. It found one gap that is worth closing before the last review (`f7d-o/t052.json` and `f7d-o/REPLAY.md` beside this file).

**F-T-052-873 (MINOR):** no test notices when erasing a chat also empties the copy that a report stored EARLIER has kept. Case 1 stores such reports at 47 hours and erases at 49, but never reads the copy again.

**What must be true afterwards**
1. Case 1, at 73 hours, reads the chat report stored at 47 hours again and expects its text and its time unchanged (the time moved back with the fixture, as everything else). For the ends that are for good this is after the erasing. If the same check costs nothing extra for "D is suspended", let it run there too. In the two block cases also D's own report.
2. Expected values are fixed or taken at 47 hours, never read from the same row at the same moment. The check must fail, not pass, if there is no such report row.
3. Nothing else changes: only `f7-story.test.ts`, a handful of lines; no other expectation, no product code, no older test, no new file.

**Fault,** module cache off, proven loaded, restored in a `finally` block: `n2` of `f7d-o/faults.mjs` (the deleting step also sets `evidence_text` and `evidence_sent_at` of the reports to NULL). It must be red now in case 1. One more of your own: only the time is emptied, not the text; also red.
**Checks:** case 1 to 3 and the rest of `f7-story.test.ts` three times, `f7-clock.test.ts` once, `ended.test.ts`, `f6b-hold.test.ts` and `src/lock-sites.test.ts` once, typecheck, lint.
**Pull request text:** `data/f7e/pr-body.md`, beginning with the text of `f7d-build/pr-body.md`: case 1 names the new check; headings and results name this last state, without "F7c" or "F7d" leftovers.

**Rules:** as in `f7d-brief.md`: scratch `data/f7e/` (make the folder in a command of its own first); database `yaarian_f7_test`, dropped at the end; one worker. Commit with your trailer, push only your own branch by name, once. No install, fetch, container, pull request, push to `main` or force-push; no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no subagents. A dcg block or a refused request: stop, report code and command (D-162, D-583 edits allowed). Skip `shipctl report`. Leave your scratch until I copied it.
