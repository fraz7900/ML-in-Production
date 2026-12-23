# #204 (T-039 S4.3b, the one command that runs the phone test): take in #203 and close the open points before its first review

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know) and, below them, your plan in at most eight lines; then STOP until the orchestrator replies.

- **Folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-s4-3-computer`, branch `agent/T-039-s4-3-computer`, head `93c1fc02`; packages installed, shared code built. The pull request #204 stands on #203 (`agent/T-039-s4-3a-cleanup`), which is final at `15400159b5a829c2eae829e45526ebe4245641a6` and has passed its Opus review.
- **Read in the main checkout** `/home/fraz79/projects/paseo-trial-repo` (read only), folder `ship/reports/review-artifacts/T-039/`: `s4-3-brief.md` (what the command must do; still valid), `t039-s4-harness.md` sections 3 and 6; the findings F-T-039-728 (`data/reviews/pr203-opus-r1.json`), 804 (`pr203-opus-r2.json`), 861 and 862 (`pr203-opus-r3.json`).

## What it is for
One command on the computer starts everything for the test in which two phones hear each other, and afterwards leaves nothing behind. **A person must always be told what was left over and how to end it.**

## Do
1. **Merge** commit `15400159` into the branch with an ordinary merge (it is already in this repository; no fetch). Solve conflicts so that the files of #203 stay exactly as they are in `15400159`, except for points 5 and 6. Adapt the code to `readRunNote`, which now answers `missing`, `unreadable` or `ok`: an unreadable note is said in one plain sentence, is never overwritten and never read as "nothing to stop".
2. **728, first part:** when `withBackend` fails in its own clean-up, the database and the process that it names are shown as leftovers with the command that ends them, and the note keeps them. The note says "stopped" only when nothing at all is left. The sentence "Stopped after an unexpected error." alone is not enough. No raw error text on the screen: take only the name of a database that this run made.
3. **728, second part:** a new run that finds the note of a run that has not ended says so and stops, with the hint `--stop`; it never writes over that note.
4. **804:** every clean-up step has a limit above the limit of what it calls (LiveKit stop up to 90 s, an adb call up to 60 s), as named constants.
5. **861:** the message for a child process that could not be stopped names its process number (in `e2e-backend.ts`).
6. **862:** one test in `phone-test-cleanup.test.ts`: run and drop fail, stop is good: the run's error comes first and the database is named.

## Tests first (red, then green)
With doubles, as in the existing tests; no sleeps; nothing depends on a fast computer. For each of 1 to 6 one test that turns red when its line is taken out; undo each breakage. The privacy test (no serial, token, key or handle in any output or note) also covers the new sentences. The existing tests stay; none becomes weaker.

## Limits
- About 200 changed lines beyond the merge; clearly past 280: tell me first.
- No change under `apps/mobile/src`, `packages/shared`, the server or `infra/`; no `package.json`; no new package. No phone, `adb`, Docker or LiveKit is started, and no database except one that a test makes and removes itself.
- Not here: 841 and 842 (the fake of the sound check), 726 and 746 (before S4.4), 863, 864.
- Checks: the script tests, the jest file in `apps/mobile/__tests__/`, typecheck, the scripts' type check, lint of the changed files, `bash scripts/check.sh`; at most 2 workers. WIP commits stay local; push once at the end (GitHub checks are stopped for a billing reason; that is known). The text of the pull request goes into `data/pr204-body.md`: what it does, what was added, what is not verified; no results of reviews.
- Commands (D-331): new files with your write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`; scratch only in `data/<name>` at the root of the folder, cleaned at the end with `agent-scratch-clean`. A blocked plain command ends that step and is reported as not verified; a blocked git command: report the code and WAIT. Nobody uses `dcg allow-once`. No fetch, no install. Nobody pushes to `main`, force-pushes or deletes it.

Finish with a short message: head, lines, what each test proves, results, open points.
