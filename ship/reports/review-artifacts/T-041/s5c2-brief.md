# T-041 S5c2: a block never waits for a held call, and a room repair lets go after 4 seconds

You built S5a and S5c1. First answer in at most ten lines: what in the design does not fit the code, how you cut it, and the size; then STOP until I reply.

- **Base:** new branch `agent/T-041-s5c2-held-row` from `c7c03b5d` (`agent/T-041-s5c1-must-end`, passed its first review), in the folder named in the message. No fetch. A blocked git command: report the code and WAIT.
- **Read in the main checkout** (`/home/fraz79/projects/paseo-trial-repo`): the design `ship/reports/review-artifacts/T-041/t041-s5-design.md` (revision 3), **section 5** (all of it) and tests 9 and 10 in section 8; `s5-design-opus-r2/` (the prototype with SKIP LOCKED and the 4-second rule); D-363, D-394, D-405 in `ship/decisions.md`; F-T-041-1105 in `data/reviews/t041-s5a-opus-r1.json`; F-T-041-1221, 1222, 1223, 1225 in `data/reviews/t041-s5c1-opus-r1.json` with scripts in `s5c1-opus-r1/`; what the S5b reviewer wrote for this slice (below).

## What it is for
Today a block waits when the row of the running call is held, for example while the server repairs a room that LiveKit answers slowly. Then the app says "Couldn't block this person", which is false. **After S5c2 a block is stored at once and answers 204; the loop of S5c1 ends the call.**

## Build (tests first)
0. **Before any line changes (1105):** a test with a forced order: the block beside the ring sweep, and beside a hang-up that already holds the row. It must turn red when the row lock of the block is simply taken away.
1. `safety/routes.ts`: the block reads its live call with `FOR UPDATE SKIP LOCKED`; a held row is left to the loop. The open talk requests, the friendship and the consent end in the same transaction as today.
2. `rooms/media.ts`: every clean-up or repair of a call that is still LIVE starts no new LiveKit request once it has held the call row for 4 s; it postpones itself and commits. The time counts from taking the row, a probe for a pending record included. For ended calls nothing changes.
3. **What must hold in between** (from the S5b review): from the block's commit on, token, join and accept refuse with `not_accepted`, the token without waiting for the held row; the later end by the loop still reads as a hang-up, a cancel or a decline. S5b is not in this base: test the join and the end here, and write the token and accept case so that it can be switched on when S5b is merged in (say how in the text).

## Small points of the S5c1 review
- 1221: the list query of the loop reads the live calls first, so that ended calls are not touched; the same rows (compare on random data), the plan and the time at 40,000 ended calls into the text.
- 1222: the README says how long it takes with many calls (25 for each pass of 3 seconds).
- 1223: tests for the four breakages that stay green today (two passes at once; a close that does not wait, in the loop and in the app; a missing switch row).
- 1225: the two tests in section 6 of `docs/finish-on-ineligibility.md` ask for the new kind of end.

## Tests
Test 9 (a) and (b) as in the design, with a LiveKit that answers just under 2 s; test 10 again with the block that skips, 20 rounds, both orders (stagger the starts as you did). Wait for states, never for a fixed time; generous limits. Each breakage in the table turns its test red once.

## Limits
- About 260 lines with tests; past 330 tell me first. CRITICAL area (`safety/**`, `rooms/**`, `calls/**`).
- Not in this slice: the closing of an account (S5c3), the token route and the accept (S5b), the app, `packages/shared/**`, the 503 for an ended call whose room is not closed (D-365).
- Search `projects/yaarian/scripts` for anything that changes (D-405). Checks: single files (2 workers); the full backend suite and `npm run test:e2e` once each, **after asking me**; typecheck, lint, `bash scripts/check.sh`. WIP commits stay local; push once, when all is green; no pull request; text into `data/pr-t041-s5c2-body.md`, without results of reviews.
- Commands as in D-331; scratch only in `data/<name>`; a blocked command is reported; nobody uses `dcg allow-once`. No fetch, no install, no `shipctl report`. Nobody pushes to `main`, force-pushes or deletes a branch.

Finish with a short message: head, lines, what each test proves, the changed tests, results, open points.
