# T-041 S5b: the room token and the accept say no more than an ordinary end

You built S4b (the token route by kind of call). First answer in at most twelve lines: what in the design does not fit the code, how you cut it, the full list of existing tests that change, and the size; then STOP until I reply.

- **Base:** new branch `agent/T-041-s5b-token-accept` from `dfe0e94d` (`agent/T-041-s5a-one-ending`, pushed; its reviews are running; a finding there comes in later with a merge), in the folder named in the message. No fetch. A blocked git command: report the code and WAIT.
- **Read in the main checkout** (`/home/fraz79/projects/paseo-trial-repo`): the design `ship/reports/review-artifacts/T-041/t041-s5-design.md` (revision 3): rows 5 to 8 and the second table in section 3, **"Token route and accept" in section 4**, section 5, tests 4 and 5 and the twin test in section 8, "Existing tests that change", section 9 (S5b); the findings F-T-041-987, 988, 995, 997 in `data/reviews/t041-s5-design-opus-r1.json` and `-r2.json`; `s5-design-opus-r2/review-accept.ts`; D-345, D-347, D-368, D-379 in `ship/decisions.md`.

## What it is for
After S5a a block ends a call like an ordinary end. But a request for a room token, or tapping "Accept", can still name the reason (`not_friends`, `suspended`, `no_mutual_consent`), or answer faster than after a hang-up. **The other person must not learn from the code, the text or the waiting that they were blocked, that staff acted, or that consent was withdrawn.**

## Build (tests first): section 4 is exact; follow it
1. `mint-precheck.ts`: the early refusal of an ended call for **every** kind of call, before the session rule, friendship, consent and accounts: `cancelled`, `declined`, `ended` give 403 `not_accepted`; `expired` keeps `ring_expired` for friend calls.
2. `eligibility.ts`, `roomRefusal`: every other reason answers `not_accepted` for friend calls too; the exact reason only as `logCode`.
3. The accept (`calls/routes.ts`): a refusal because of the other person or the pair answers 409 `not_accepted`, one word for every reason, the reason only in `logCode`. **Not `conflict`** (995: the app would wait until the ring runs out). The callee's own settings (`receiving_off`, `quiet_hours`) stay named.
4. The twin test of S5a gets the token and the accept.

## Tests
- Test 4 with the clean-up held at a barrier in LiveKit (assert that the barrier was reached): the token reply arrives **while it is held**, after a hang-up and after a block.
- Test 5: a cause stands while the call still lives (block, suspension, withdrawn consent, written by SQL): token 403 `not_accepted`; accept 409 `not_accepted`; the same status, body and headers for every reason.
- For the app, only by reading: what does it show for 409 `not_accepted` at the accept ("This call can't continue.") and for each 403? If something there does not fit, tell me; change nothing in the app.
- Each breakage in the table of section 8 turns its test red once; undo each.
- **Existing tests:** each one that named a reason now expects `not_accepted` in the reply AND the exact old reason as the error code in the captured log line. A test that loses its reason counts as weakened.

## Limits
- About 320 lines with tests; clearly past 420: tell me first. CRITICAL area (`rooms/**`, `calls/**`).
- Not in this slice: the loop (S5c1), held rows and the 4-second rule (S5c2), the app, `packages/shared/**`, practice calls beyond what S4b did.
- Checks: single files while you work, at most 2 workers; the full backend suite once, **after asking me** (`--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`); typecheck, lint, `bash scripts/check.sh`. WIP commits stay local; push once, when all is green; no pull request; text into `data/pr-t041-s5b-body.md`, without results of reviews.
- Commands as in D-331: Write and Edit tools for files, short plain commands, no heredoc. No `git fetch`, no install, no `shipctl report`. Nobody pushes to `main`, force-pushes or deletes a branch.

Finish with a short message: head, lines, what each test proves, the changed tests, results, open points.
