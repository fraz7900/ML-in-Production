# T-041 S5c1: a small loop ends every call that may not go on

You built S4d (the 30-second loop) and S5a (one way to end a call). First answer in at most twelve lines: what in the design does not fit the code, how you cut it, the query in words, and the size; then STOP until I reply.

- **Base:** new branch `agent/T-041-s5c1-must-end` from the S5a head named in the message (`agent/T-041-s5a-one-ending`), in the folder named there. S5b is built beside it and is not needed here. No fetch. A blocked git command: report the code and WAIT.
- **Read in the main checkout** (`/home/fraz79/projects/paseo-trial-repo`): the design `ship/reports/review-artifacts/T-041/t041-s5-design.md` (revision 3): section 2 (causes and "by"), **"`calls/must-end.ts`" in section 4**, section 5, tests 6, 7, 8, 10 and 13 in section 8, section 9 (S5c1); D-363 to D-368, D-379, D-394 in `ship/decisions.md`; F-T-041-1101, 1103, 1104 in `data/reviews/t041-s5a-opus-r1.json` with scripts in `s5a-opus-r1/`.

## What it is for
Today nobody ends a live call when the operator suspends or bans an account, sets a restriction or switches practice calls off: there is no route for it, only SQL. **Within about 3 seconds such a call must end, as if the person concerned had hung up.** The loop is also the safety net for the next slice, in which a block no longer waits for a held call row.

## Build (tests first): section 4 is exact; follow it
1. `calls/must-end.ts`: an own timer every 3 s on the maintenance pool, never two passes at once, stopped like the 30-second loop: no new call is begun after close. The stop signal is set at the START of the close (the open point F-T-041-1081/1082 of S4d is with the user as D-385: do not repeat that gap here, and do not change S4d here).
2. One plain query lists at most 25 live calls that must end, with a cursor that goes round. For each: one transaction, `lock_timeout` 250 ms, `lockCall(…, live)`, then the same query for this one id; cause and `by` come from that second query; then `endLiveCall(…, closeRoom: "later")`. A held row is skipped and comes again.
3. Causes in the order block, account, restriction, switch. `closed` counts as the person's own hang-up; compare the word only, the migration comes with T-048. It does not look at email, consent or friendship.
4. One failing call does not stop the others; one fixed log code without ids if a pass fails.
5. `lock-sites.ts` gets the new file.

## From the two reviews of S5a (the second: `data/reviews/t041-s5a-astra-r1.json`, scripts in `s5a-astra-r1/`)
- 1101 and 1123: the note in `docs/finish-on-ineligibility.md` names D-379, and the rows of its table in section 1 (lines 35 to 37) and section 8 say how a suspension and a block end a call now.
- 1103 and 1121: a test for `later` with a ring that runs out between the look and the write; it must turn red when `closeRoom` is left out in the second `expireCall` (`calls/end.ts:27`).
- 1104: the test of talk requests also covers the blocker's own request, requests with third people, and a request that is already closed.
- 1122: one test holds the default cause `lost` of `finishCall` again.
- 1124: the test name in `calls-kind.test.ts:280` says "blocked", not "lost".

## Tests
- 6, 7, 8 as in the table, each with its breakages turned red once and undone. For 8: LiveKit silent, also for a call whose time is over; 25 calls that fail do not keep a 26th out.
- 10: the loop beside hang-up, accept, block, ring sweep, clean-up and the 30-second loop, 20 rounds each: one end, one event for each person, no deadlock.
- 13 is a measurement, not a committed test: healthy joins with three maintenance connections, one long clean-up and both loops on held rows. Put the numbers into the text. If a join stays undecided, stop and tell me.
- No test may depend on a fast computer: wait for a state, never for a fixed time; limits generous (see T-047 S2).

## Limits
- About 400 lines with tests; clearly past 480: tell me first and propose a cut. CRITICAL area (`calls/**`).
- **Not in this slice:** `SKIP LOCKED` in the block and the 4-second rule (S5c2); the closing of an account (its own small slice S5c3, together with T-048 S3a); the token route; the app; `packages/shared/**`; staff routes (T-025).
- Checks: single files while you work, at most 2 workers; the full backend suite once, **after asking me** (`--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`); typecheck, lint, `bash scripts/check.sh`. WIP commits stay local; push once, when all is green; no pull request; text into `data/pr-t041-s5c1-body.md`, without results of reviews.
- Commands as in D-331: Write and Edit tools for files, full paths, short plain commands, no heredoc, no variable in a redirect, no `rm` or `mv`; scratch only in `data/<name>` at the root of the folder; a blocked command is reported, never worked around; nobody uses `dcg allow-once`. No `git fetch`, no install, no `shipctl report`. Nobody pushes to `main`, force-pushes or deletes a branch.

Finish with a short message: head, lines, what each test proves, the changed tests, the measured numbers, results, open points.
