# F8: the report form and its words (T-048), app only

You build one small slice of the Yaarian app. Read first `PROJECT.md`, `docs/project-map.md`, Parts C and D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go.

- Start: `964d5afd8f69f2d0c2f48efc17614e93af018846` (`main`). New branch `agent/T-048-f8-report-words` from it, in this folder. Builder: Sol, not Helium, because the Gemini week is almost used up.
- All points are MINOR from earlier reviews. The full texts are in `/home/fraz79/projects/paseo-trial-repo/data/reviews/`: `t048-f5c-astra.json` (761), `t048-f5h-opus.json` (817, 818, 819), `t048-f5-astra.json` (743), `t048-f5-opus.json` (732). Read them, change nothing there.
- Reproductions that exist: `u.test.ts` in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-048/f5h-o/`. The review logs that the JSON files name under `data/` may be gone; then write the reproduction from the text.

## What must be true afterwards

| Point | Now | After |
|---|---|---|
| 761 | A report is sent, its failure is said, the person changes the words, then the first report's answer comes late (204). The new words stay but "Send report" is off, so the changed report cannot be sent. Cause: `closeAfterLateThanks` in `ReportPanel.tsx` notes the words of now instead of the words that were sent. | The changed words can be sent as a second report. Unchanged words cannot be sent twice, as today. |
| 817 | A report sent from a call's own form gets no thanks when the answer comes in time but the call's screen is gone. Cause: `succeeded` in `ReportPanel.tsx` treats every request from a call as seen. | A REPORT gets its thanks once, as from a message or a profile. A BLOCK from a call behaves exactly as today. |
| 732 = 743 | In `safetyOutbox.ts` a success or "Close" forgets the person's fallback words by comparing equal text. Two forms with the same words: sending one also drops the fallback that the other form had put down. | Sending or closing forgets only the draft that was sent or closed, by identity, as `giveUpDraft` already does for "Close" at a place. Words sent and not changed are still forgotten; nothing the person typed elsewhere is lost. |
| 818, 819 | The code is right, but no test notices two faults: a Block thanked as a report; the claim of an enclosing receipt not given back. | One test for each (take over U1, and U2 or U4), red with its fault. No product change for these two. |

If 732/743 needs more than about 40 changed product lines, stop and tell the orchestrator: then it gets its own slice.

**Not in this slice:** 752, 753, 800, 801, everything of T-054, `SignedInApp.tsx`, the server, `packages/shared`, texts on the screens.

## Order of work

1. First commit: reproductions as red tests in a new file `apps/mobile/__tests__/f8ReportWords.test.ts` (or `.tsx`, like its neighbours). Show each red with its reason (an assertion, not a wrong file name).
2. The repairs, small. Then the two tests for 818 and 819.
3. Your own planted faults one by one, jest's cache off, each proven loaded by a mark, with a table: at least the old line of 761, 817 and 743 put back, an unchanged report that can be sent twice, a Block from a call that is now thanked, 818 and 819.
4. No older test is changed. If one goes red, stop and tell the orchestrator.
5. Typecheck, lint, the new file and the near suites (everything that names the outbox, the report panel or a call screen). Not the full app run: the orchestrator does that. At most four workers: the machine is shared. "Not run" is an honest answer.

At most 400 changed lines together with tests.

## Limits

Only this worktree; scratch `data/f8/`, made in a command of its own before the first log goes there. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`. A dcg block: stop, report code and command, find no other way (edits of your own files with the edit tool: D-162, D-583). No install, fetch, container, pull request, push to `main`, force-push or subagents. Leave files alone that you did not make. No personal, cost, tester or legal details in commits. Asking for escalated permission is the normal way out of your own sandbox: put scripts into your scratch and ask to run whole scripts, few and larger.

Commit with the trailer `Co-Authored-By: Codex <noreply@openai.com>`. Push only your own branch by name (`git push origin agent/T-048-f8-report-words`), when the slice is ready or as the 30-minute save.

**Answer in few lines:** the full head, what changed in which file, the red-then-green list, the fault table, what was not run. Write it also to `data/f8/pr-body.md`. Leave the scratch until the orchestrator has copied it. Skip `shipctl report`.
