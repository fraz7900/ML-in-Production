# F5c: the last narrow repair of the report thanks (T-048), app only

Start: `998c7bee04e38534a11e4e199209d0175f02813e` (your F5b). New branch `agent/T-052-f5c-thanks-once` from it. The Opus review of F5b passed T-052, T-054 and T-055 and failed T-048 on one point (750). This is the ONE narrow pass that is left (D-269): only the table below, nothing beside it.

**Read first:** D-549 in `ship/decisions.md`; `f5b-o/t048.json` and `f5b-o/t052.json` beside this file (750, 751, 753, 700); the reproductions `f5b-o/q4.test.ts` (Q4a), `q5.test.ts`, `q1.test.ts` (P1, P2, P5).

## Why it happened
Two places can say the thanks, the form and the app's line. The form takes the receipt also when it cannot say it, because a screen ("Please update") lies over it. And the app's line does not know what it has already said, so it says it again when React builds it anew at another place of the tree.

## The rule after this repair
**Who takes a receipt must be able to say it now. What was said once is never said again.**

| Point | Now | After |
|---|---|---|
| 750 MAJOR | A late thanks comes to an open form of the same message while a cover lies over it: the form takes the receipt, stays silent, and nobody says it. | A covered form does NOT call `claimThanks()`. It still does its own work in silence: its old failure line goes away (`put(kind, NO_LINE)`), its snapshot is set and it closes under the same conditions as today. The app's line takes the receipt, waits while a form is open or a cover is up, and says it once when both are gone. An uncovered form says it itself, as today. Both places in the `onSent` listener (after a failure, and for a form opened again). |
| 751 MAJOR | iOS: a thanks that the app's line has said is said a second time after "Back" from the chat, or when a chat is opened from the list. | Said once for each receipt, by its id, wherever the line is built anew. A line that was already said and is built anew shows and says nothing. A NEW receipt with the same words is said again (742 stays repaired). |
| 753, first half | The thanks waits under a cover, the chat beneath closes: it is lost, because "shown" is noted when it is drawn, also under a cover. | "Shown" is noted only when the line really stood uncovered. After the cover goes it is said once. |
| 700 | Three faults stay green: every person counts as a friend; a report accepted in time is not remembered; a suspension empties the friend memory. | One test for each, red with its fault. No product change. |

A simple way, yours to improve: `LateReportThanks` tells the app through a callback that it stood uncovered with this id; the app keeps the last said id in a ref and gives it to the line; the line decides at its mount whether it is old. No new module, no timer, no change of the `SentListener` type.

**Not in this pass** (backlog, do not touch): 752, second half of 753 (Android, a Block right after), 743, F-T-054-200, 220, 221, and an answer that comes in time (not late) under a cover, which is silent as before.

## Order of work
1. First commit: the reproductions as red tests in a new file `__tests__/f5cApp.test.ts` (750 on iOS and Android in both ways, "failed line up" and "form opened again"; 751 "chat by Back" and "open chat"; 753 first half). Show them red, with the reason. Do not copy review logs or folders in.
2. The repair, small. Then the three tests of 700.
3. Your own faults one by one, the file cache off, each proven loaded by a mark, with a table: at least (a) the covered form claims again, (b) the covered form keeps its old failure line, (c) the covered form does not close, (d) the said id is not kept, (e) every receipt counts as said, (f) "shown" noted under a cover, (g) the uncovered form no longer claims, and the three of 700.
4. The earlier reproductions of 741, 742, 730, 731 stay green unchanged. No older test is changed. If one goes red, stop and tell me.
5. Typecheck, lint, the touched and near app suites. NOT the full app run: I do that. "Not run" is an honest answer.

**Commands:** tests as in F5b. Commit with the trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`, push only your own branch by name. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block: stop, report code and command, find no other way. No install, no fetch, no container, no pull request, no push to `main`, no force-push. Leave files alone that you did not make; `data/orch-f5-cache` is mine. The repository is public: no personal, cost, tester or legal details.

**Answer in few lines:** the head, what changed in which file, the red-then-green list, the fault table, what was not run. Write it also to `data/f5c/pr-body.md`.
