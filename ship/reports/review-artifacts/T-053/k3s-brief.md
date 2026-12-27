# K3s: the staff menu says what is true now (T-053), server only

You build one small slice of the staff command. Read first `PROJECT.md`, `docs/project-map.md`, Parts C and D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go.

- Start: `964d5afd8f69f2d0c2f48efc17614e93af018846` (`main`). New branch `agent/T-053-k3s-menu-words` from it, in this folder. Builder: Sol, not Helium, because the Gemini week is almost used up.
- All points are MINOR from earlier reviews. Full texts in `/home/fraz79/projects/paseo-trial-repo/data/reviews/`: `t053-k3m-opus.json` (762, 763, 767, 768), `t053-k3m-astra.json` (783, 784), `t053-k3p-opus.json` (820 to 823), `t053-k3p-astra.json` (845), `t055-k3p-opus.json` (445).
- Reproductions and faults, in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053/`: `k3m-o/`, `k3m-s/`, `k3p-o/`, `k3p-s/` (each with a `REPLAY.md`). Read them, change nothing there. If one is not there, write it from the text.

Product files: `services/backend/src/staff/menu.ts` and `decisions.ts`, for 763 perhaps the look-up's reader. New test file `services/backend/src/staff/k3s-menu.test.ts` (split it by subject if it grows long).

## What must be true afterwards

| Point | After |
|---|---|
| 762 | `m` with no other open report left does not open the same report again and writes no second `open_report` line. The report stays, with "No other open report." |
| 763 | A handle whose newer account is closed too: the look-up says so before the question "Type code", and that this person's newest handle must be looked up instead. It does not name that handle. The refusal after the word stays, for a change that comes in between. |
| 767 | "It could not be read. Nothing is shown." stands once on the menu, never twice. |
| 783 | "Your account is gone" with the advice to restart stands only while it is true: once a linked successor lives, the refreshed menu no longer says it. |
| 784 | The line about a window that is too narrow is shown once and is gone at the next Enter, as `lostPhone` already does it with `shownOnly`. |
| 820 | After a handle that nobody has, the notice of the last decision is still kept: it stands exactly once on the next menu and exactly once on the next confirmation page, also when the screen was cleared in between. "No account has that handle." itself is not kept. |
| 821 | The answer `banned` speaks of then, not of now: "The person was banned at that moment. Nothing was done." |
| 822, 823, 445, 845, 768 (a) (b) | Tests only: each turns red with its fault as the finding names it. The product is right. |

768 (c) is not in this slice: `k3h-missing.test.ts` stays as it is.

**Not in this slice:** 751, 764, 765, 766 (Ctrl-C and waiting limits; `main.ts`, `codes.ts`), new menu points, `packages/shared`, the app, the rest of the server.

## Order of work

1. First commit: 762, 763, 767, 783, 784, 820, 821 as red tests. Show each red with its assertion.
2. The repairs, small: about 50 product lines. If it grows beyond 80, or 763 needs more than one added field in the look-up's query, stop and tell the orchestrator.
3. The tests for 822, 823, 445, 845, 768 (a) and (b).
4. Your own planted faults one by one, `--no-fsModuleCache`, each proven loaded by a mark, with a table: the old line of each repaired point put back, and the faults of step 3.
5. Older tests: only the one sentence of 821 may be adapted where an older test spells it out; list each place. Nothing else in an older test changes. If one goes red for another reason, stop.
6. `src/staff` whole, `src/lock-sites.test.ts` and its neighbours, typecheck, lint. Not the whole server and not the end-to-end scripts: the orchestrator does that. At most two workers: the machine is short of memory. "Not run" is an honest answer.

At most 400 changed lines together with tests.

## Limits

Only this worktree; scratch `data/k3s/`, made in a command of its own before the first log goes there. Own database `yaarian_k3s_test` on 127.0.0.1, dropped at the end by its full name; the containers are running, start or stop none. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`. A dcg block: stop, report code and command, find no other way (edits of your own files with the edit tool: D-162, D-583). No install, fetch, container, pull request, push to `main`, force-push or subagents. End only processes of your own. Leave files alone that you did not make. No personal, cost, tester or legal details in commits. Asking for escalated permission is the normal way out of your own sandbox (the database needs it): put scripts into your scratch and ask to run whole scripts, few and larger.

Commit with the trailer `Co-Authored-By: Codex <noreply@openai.com>`. Push only your own branch by name (`git push origin agent/T-053-k3s-menu-words`), when the slice is ready or as the 30-minute save.

**Answer in few lines:** the full head, what changed in which file, the red-then-green list, the fault table, what was not run. Write it also to `data/k3s/pr-body.md`. Leave the scratch until the orchestrator has copied it. Skip `shipctl report`.
