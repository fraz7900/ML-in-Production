# T-041 S5c3: the closing of an account ends its call, and the points that wait for all slices together

You built S5a, S5c1 and S5c2. First answer in at most ten lines: what in the design does not fit the code as it is when everything is together, how you cut it, and the size; then STOP until I reply.

- **Base:** the branch `agent/T-041-s5c3-closing`, already made in the folder named in the message: all finished slices together (`935a706c`, the rehearsal of today; report and hand edits in `ship/reports/review-artifacts/ci/restack-rehearsal.md` and `-hand-edits.diff`) plus S5c2 (`128515d0`). Nothing of the merge is yours to change, except the points below. No fetch.
- **Read in the main checkout** (`/home/fraz79/projects/paseo-trial-repo`): the design `t041-s5-design.md`, section 6 (closed accounts) and section 5; `ship/reports/review-artifacts/T-048/design.md` (revision 3), sections 3.4, 3.5 (the closing and its order of locks); D-365, D-397, D-412, D-422, D-431, D-432 in `ship/decisions.md`; the findings named below in `data/reviews/`.

## Build (tests first), in this order; each its own commit
1. **R1** (`ci/restack-rehearsal-r1.patch`): the helper of `calls-must-end.test.ts`, so that the suite is green with migration 029; `S5B_MERGED = true` in `calls-held-row.test.ts`.
2. **The closing:** after its step 9 the closing of an account reads that account's one live call with `FOR UPDATE SKIP LOCKED` and calls `endLiveCall` with cause `hangup`, `by` = the closed account, `closeRoom: "later"`. A held row is left to the loop. The other person sees an ordinary end. Ending the call is the LAST thing the closing does that can wait (rule from the design of S6).
3. **F-T-041-1201** (`t041-s5b-opus-r2.json`): a sign-in that ended while its token request waited for the room probe gets no token: the sign-in is read again under the locks.
4. **F-T-041-1081, 1301** (the user's decision D-431, a condition before the 30-second loop may be switched on): who has arrived is remembered for the CALL, not for the room; the count of the 30 seconds stays with the room. The reviewers' cases: `s4d-astra-r3/arrival.test.ts`, `s4d-opus-r4/room.test.ts` and `model.test.ts`. **1321:** without a loop nothing is remembered.
5. **S4c:** 922 (`FOR UPDATE ... SKIP LOCKED` in the closing pass, so that one held row does not hold up the others), 921, 961, 962.
6. **Texts:** the comment on the maintenance pool in `app.ts` (who uses it now, and that test 13 measured three connections as enough for the two loops); the T-048 part of the README that S5 has made untrue (rehearsal report, "silent contradictions" 3).

## Tests
The closing beside: hang-up, accept, block, both loops, a repair that holds the row, a new account on the same phone at the same moment: one end, one event for the other person, none for the closed one, no deadlock (20 rounds, both orders really tried); the closing never waits longer than its own limit. The twin test: a closed account looks to the other person like a hang-up, a cancel or a decline. For 4: the random schedules, with and without the repair.

## Limits
- About 420 lines with tests. **At 400 tell me**; points 5 and 6 are the natural second branch. CRITICAL area (`auth/**`, `calls/**`, `rooms/**`).
- Not here: talk requests (S6), the app, `packages/shared/**`, the switch of any loop.
- Checks: single files (2 workers), independent ones side by side; the full backend suite and `npm run test:e2e` (line 225 is right in this base) once each **after asking me**; typecheck, lint, `bash scripts/check.sh`. WIP commits stay local; push once; no pull request; text `data/pr-t041-s5c3-body.md`, without results of reviews.
- Commands as in D-331; scratch only in `data/<name>`; a blocked command is reported; nobody uses `dcg allow-once`. No fetch, no install, no `shipctl report`. Nobody pushes to `main`, force-pushes or deletes a branch.

Finish with a short message: head, lines, what each test proves, the changed tests, results, open points.
