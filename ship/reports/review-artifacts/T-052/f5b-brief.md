# F5b: the one repair after the reviews of F5 (T-048, T-052, T-054)

Part of: the app for the first small test (`docs/project-map.md`). New branch `agent/T-052-f5b-app-repair` from `2763e844858103471bc875ec55d253e3600b8046` (head of `agent/T-052-f5-app-sentences`). App only: `projects/yaarian/apps/mobile/src`. Read `PROJECT.md`, `docs/lessons.md` Parts C and D, D-549, and beside this file `f5-brief.md`. Results, read only, in the main checkout `/home/fraz79/projects/paseo-trial-repo`: `data/reviews/t0{48,52,54}-f5-{astra,opus}.json`; reproductions `ship/reports/review-artifacts/T-052/f5-s/` (`probe.test.ts`, `more.test.ts`) and `f5-o/` (`p_last`, `p_thanks`, `p_asked`, `p_more`).

**First commit: the reproductions of the three MAJOR points as red tests,** as close to the reviewers' as the suite allows. Then:

| Points | What must be true |
|---|---|
| F-T-048-741 (MAJOR) | One report is thanked once. Today the open form (`ReportPanel.tsx` 208 and 217) and the app (`SignedInApp.tsx`, `onSent`) both take the same receipt: after "Back" it is said a second time. The outbox decides for each receipt who says it, exactly one; not the order in which two listeners were added. Both ways of the reproduction: the 30 s limit, and form left and opened again |
| F-T-052-671 = 662 (MAJOR), F-T-054-191, 201 | That somebody is a friend is remembered for the sign-in, beside "asked" and separate from it (`viewmodel/askedRequests.ts`), and emptied where that is emptied. A profile opened again names the chat in the Block question from the first moment, also when the list is slow or failed. Only an answered list that was asked for later, and in which the friendship is not there, takes it back. With a known friend the profile says neither "You've sent a request ..." nor "Answer under Requests", but the neutral line that exists |
| F-T-052-672 = 660 (MAJOR) | "If you want to report a message, do that first." goes by the message, not by the open form: gone while a report about THIS message is being sent and after it went through, also when the form is opened again or another reason is picked; there for every other message; back when the report failed. Kept for the sign-in, with ids only |
| F-T-048-742 | Two late receipts one after the other are two: the second is said too |
| F-T-048-730 | A late thanks that arrives under a cover is said when the cover goes, as `SaidError` does it |
| F-T-048-731 | A thanks that still waits beside an open form is not lost when the form is left by a tab. One that was shown does not come back |
| F-T-052-661 | Android: a line that joins an open Block question is mounted empty and filled after, like `LateReportThanks` |
| F-T-054-190 | A failed send does not replace a line that a list has set ("They've already asked you ...") |
| Tests only: F-T-048-733 = 740, F-T-052-663 = 670, F-T-054-192 | Each of these planted faults turns a test red: Opus d1, d3, d4, d7, b2, b4, b6, b7, n1, n3, a7, a11 (`f5-o/faults.js`); Astra `equal`, `during`, `split` (`f5-s/faults.js`) |

**Not in this job** (backlog, older than F5): F-T-048-732 = 743, F-T-054-200. The words of all sentences stay. `packages/shared` and the server stay untouched.

**Faults, one by one,** jest's cache off, proven loaded by a mark in a file, taken back, in a table: those named above, and at least one for each line of the table, among them: the friend memory not emptied at sign-out; taken back by a list that was asked for earlier; taken back by a failed list; "reported" remembered although the report failed; both places say the thanks; nobody says it.
**Older tests:** none changed without my yes: name file, line, reason first.
**Size:** about 120 product lines; past 180 stop with a cut.
**Checks:** touched tests, `npm run typecheck`, lint of touched files. The full run is mine. One test run at a time, 2 workers.
**Rules:** plain short commands: no heredoc, no `sed` or `perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block: stop, report the code and the command, find no other way. No fetch, install, container, PR, push to `main` or force push. Public repository: no personal, cost or tester details. Commit and push at least every 30 minutes, only `origin agent/T-052-f5b-app-repair`. PR text `data/pr-t052-f5b-body.md`, "not verified" first. Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`.
Read-back first (five lines: goal; larger feature; what it must not touch; what depends on it; what you do not know), then wait for "go".
