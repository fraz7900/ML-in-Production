# T-041 S4d: a call with one person in it ends after 30 seconds

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Branch `agent/T-041-s4d-occupancy`, checked out in the current folder, created from #206 (`aa65f224`); packages installed, shared code built. CRITICAL area (`rooms/**`).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): the design `ship/reports/review-artifacts/T-041/t041-s4-rooms.md`: sections **4 (all), 5, 6, 7 (flag), 8 (S4d 1 to 13 and the mutants), 9, 10, 11**; D-299, D-300, **D-302**, D-305, D-318, D-324 in `ship/decisions.md`; `docs/project-map.md`; `docs/join-check.md`.

## What it is for
The user decided (D-302): the server ends a call after 30 seconds with only one person in it, or nobody. Today such a call lives until its deadline and blocks both people. Only LiveKit knows who is in a room, so a loop asks it every 3 seconds. **It must never end a call in which two people talk:** an error, a slow answer or no answer is "I do not know" and never counts as empty.

## Build (sections 4 and 5 are exact; follow them)
1. `rooms/occupancy.ts`: the pass and its counts in memory, on the monotonic clock, started beside `startSweep`; never two passes at once; eight questions at a time; no database connection while asking.
2. Ending: `lockCall`, then one statement after the last wait, then `finishCall(..., "ended", "lost")`; the five conditions of section 5.
3. The hook in `join-check.ts` (`services.occupancy?.arrived(id, identity)`), as one line at the place that the design names. S4b (`c3dec9ee`) changes this file too and is merged first: keep your change there as small as possible.
4. The flag `CALL_OCCUPANCY_ENABLED` (default off) and `const OCCUPANCY_PROVEN = false`, with the start rules of section 7. In staging and production the start is refused while it is on and not proven.
5. Fixed log codes only, without ids. One warning for a pass that takes longer than 10 s.

## Tests first
`occupancy.test.ts` with the 13 points of section 8. No sleeps: the time is an argument of the pass, LiveKit is the existing stand-in, races use `PairLockScenario`. Each mutant of section 8 that belongs to S4d turns a test red. "Unchanged and green" as in section 8.
If a sentence of the design does not fit the code (#206 has moved lines, S3c changes the ring sweep in another branch), do not guess: tell me the sentence.

## Limits
- About 400 lines (160 + 240). If it grows beyond that, the config part becomes a branch of its own on top; tell me.
- Not in this slice: attendance (S4c), the app's words (S4e), a run against a real LiveKit (it needs its own logged test, D-302), migrations, packages, `packages/shared/**`.
- Checks: typecheck, lint, the suites named above in two or three commands side by side, at most 2 workers in total; `bash scripts/check.sh`. Other agents use the test database; repeat a time-out by itself.
- WIP commits stay local; push once, when all is green; no pull request (D-308); its text into `data/pr-s4d-body.md`.
- So that the guard dcg can judge your commands (D-331): new scratch files with the Write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command: that step ends and you tell me the code; a blocked git command: you WAIT. No `git fetch`, no install, no `sudo`; own scratch only with `agent-scratch-clean`. Leave the data of earlier reviewers alone. Nobody pushes to `main`.

Finish with a short message: head, lines, what each test proves, results, and everything the design left open.
