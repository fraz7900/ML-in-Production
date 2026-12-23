# T-041 S5a: one way to end a call, and a block uses it

You built S4d. First answer in at most twelve lines: what in the design does not fit the code, how you cut `endLiveCall`, which existing tests change, and the size; then STOP until I reply.

- **Base:** new branch `agent/T-041-s5a-one-ending` in your folder, from the newest head of `agent/T-041-s4d-config` (S4d after its pass 2), then merges of `2dbed28d` (S3c, ring sweep), `b006ea5a` (S4b, room rules) and `b04c2728` (S5-0, my contract comments). All are local branches: no fetch. I expect small conflicts only in `app.ts` and `logging.ts`: keep both sides; name each conflict and how you solved it in your first answer. S4c (`agent/T-041-s4c-attendance`) gets one more pass and is merged in later. A blocked git command: report the code and WAIT.
- **Read in the main checkout:** the design `ship/reports/review-artifacts/T-041/t041-s5-design.md` (**revision 3, final**), sections 1 to 5, 8 and 9 (S5a); the reviewer's prototype `s5-design-opus-r2/end.ts` (an aid, not a rule; it has had no review as code); D-054, D-345, D-363 to D-368 in `ship/decisions.md`.

## What it is for
When somebody blocks the other person during a call, the call must end, and **the other person must not be able to tell the block from an ordinary end**: same events, same state, same replies. Today a block ends a call as `ended`, which nothing else does at that moment.

## Build (tests first): section 4 is exact; follow it
1. `calls/end.ts`, `endLiveCall(…, { cause, by, closeRoom })`: expiry first; accepted; ringing. `closeRoom` goes through `expireCall` and `finishCall`; with `later` no path queues a clean-up behind the commit. `STAFF_END` is one value: built with (b), `ended`, also while ringing; both values are tested (D-364 is with the user).
2. The action route uses it for `end`, `decline` and `cancel`: one writer of each ending.
3. `safety/routes.ts`: the block uses it with cause `blocked`, `by` = the blocker, `closeRoom: "now"`. **The row is read as today** (skipping a held row comes with S5c2, because nothing would end a skipped call before the loop exists). Open talk requests of the pair end before it, as the design says.
4. A note at the top of `docs/finish-on-ineligibility.md`: S5 replaces its sections 1.1, 1.2 and 4 (token order).
5. `lock-sites.ts` gets the new file.

## Tests
- **The twin test** (section 8): two fresh pairs, the same steps, one ended by the ordinary act and one by a block; everything the other person gets is compared as a whole. Build it so that S5b can add the token. The wanted difference of row 23 (an open friend request) is written down in the test.
- Tests 1, 2, 3, and 10 without the loop and the closing.
- Each breakage named in the table turns its test red once; undo each.

## Limits
- About 400 lines with tests. Clearly past 480: tell me first. CRITICAL area (`calls/**`, `safety/**`).
- Not in this slice: token route and accept (S5b), loop (S5c1), held row and the 4-second rule (S5c2), app, `packages/shared/**`, a migration.
- No existing test gets weaker; each changed one goes into the text with the old rule, the new rule and the reason.
- Checks: single files while you work, independent ones side by side (at most 2 workers); the full backend suite once, **after asking me**; typecheck, lint, `bash scripts/check.sh`. WIP commits stay local; push once, when all is green; no pull request; text into `data/pr-t041-s5a-body.md`. **No results of reviews in that text.**
- Commands as in D-331: Write and Edit tools for files, short plain commands, no heredoc. No `git fetch`, no install, no `shipctl report`. Nobody pushes to `main`, force-pushes or deletes a branch.

Finish with a short message: head, base (after the merges), lines, what each test proves, results, open points.
