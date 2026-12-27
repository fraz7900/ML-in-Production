# F9: the profile's lines stay true (T-054), app only

You build one very small slice of the Yaarian app. Read first `PROJECT.md`, `docs/project-map.md`, Parts C and D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go.

- Start: `964d5afd8f69f2d0c2f48efc17614e93af018846` (`main`). New branch `agent/T-054-f9-profile-lines` from it, in this folder. Builder: Sol, not Helium, because the Gemini week is almost used up.
- Three MINOR points from earlier reviews. Full texts: `/home/fraz79/projects/paseo-trial-repo/data/reviews/t054-f5b-opus.json` (220, 221) and `t054-f5-astra.json` (200). Reproductions: `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/f5b-o/` (`q1.test.ts` P6 and P7, `q4.test.ts` Q4c) and `../f5-s/` (`probe.test.ts`, "older list from another profile"). If one is not there, write it from the text.

## What must be true afterwards

| Point | Now | After |
|---|---|---|
| 220 | A profile is open while a friendship ends. The offer to say hello comes back, but the neutral line for "already connected" stays beside it. | When a newer list shows that the friendship is gone, the line that the friendship had put there goes with it. A neutral line that answers the person's own tap (a send that the server refused) stays as today: it must not vanish at the next list. |
| 221 | A hello fails, then a list shows that the two are friends by now. The offer goes, but "Something went wrong. Please try again." stays with nothing to try again. | The failure line of that hello gives way to the neutral line, as the other lines already do. Other failure lines (report, Block) are untouched. |
| 200 | Two profiles of the same person: an older empty list of one can undo a newer confirmation that the other had from the server ("pending"), so a hello is offered again. | A confirmation from a list counts from the moment its read was asked for; an older read never undoes it. A newer read still does. |

For 200 mind the order: the confirmation must carry the number of the read that brought it, not a new number at arrival. Otherwise a list that was asked for later, but answered earlier, could no longer say the truth.

**Not in this slice:** the report form and `safetyOutbox.ts` (F8 works there), `SignedInApp.tsx`, the server, `packages/shared`, new or changed words on the screens.

## Order of work

1. First commit: the reproductions as red tests in a new file `projects/yaarian/apps/mobile/__tests__/f9ProfileLines.test.ts`. Show each red with its reason (an assertion).
2. The repairs, small: about 30 product lines in `ProfileScreen.tsx` and `askedRequests.ts`. If it grows beyond that, stop and tell the orchestrator.
3. Your own planted faults one by one, jest's cache off, each proven loaded by a mark, with a table: at least the old line of each point put back; the neutral line of a refused send cleared too; a confirmation that a NEWER read can no longer undo.
4. No older test is changed. If one goes red, stop and tell the orchestrator.
5. Typecheck, lint, the new file and the near suites (everything that names the profile screen or the asked requests). Not the full app run: the orchestrator does that. At most three workers: the machine is short of memory and shared. "Not run" is an honest answer.

At most 300 changed lines together with tests.

## Limits

Only this worktree; scratch `data/f9/`, made in a command of its own before the first log goes there. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`. A dcg block: stop, report code and command, find no other way (edits of your own files with the edit tool: D-162, D-583). No install, fetch, container, pull request, push to `main`, force-push or subagents. Leave files alone that you did not make. No personal, cost, tester or legal details in commits. Asking for escalated permission is the normal way out of your own sandbox: put scripts into your scratch and ask to run whole scripts, few and larger.

Commit with the trailer `Co-Authored-By: Codex <noreply@openai.com>`. Push only your own branch by name (`git push origin agent/T-054-f9-profile-lines`), when the slice is ready or as the 30-minute save.

**Answer in few lines:** the full head, what changed in which file, the red-then-green list, the fault table, what was not run. Write it also to `data/f9/pr-body.md`. Leave the scratch until the orchestrator has copied it. Skip `shipctl report`.
