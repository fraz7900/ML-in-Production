# T-048 S4: a block that comes after the account was closed

You built S1 to S3b. First answer in at most twelve lines: what in section 4.2 does not fit the code, how you cut it, every place that has to leave out the recipient of a held request, and the size; then STOP until I reply.

- **Base:** new branch `agent/T-048-s4-late-block` in your folder, from `fa1db22e`. S3b is under review; if a finding changes it, you take that in later with a merge. No fetch. A blocked git command: report the code and WAIT.
- **Read in the main checkout:** design `ship/reports/review-artifacts/T-048/design.md` (revision 3), section 4.2 (all of it), 3.5, 9 (S4, tests 1 to 6; test 7 is dropped, because the user chose (a) in D-356, see D-367), 10; the SQL that was tried in `design-opus-r1/` and `design-opus-r2/`; D-345, D-349, D-357, D-367 in `ship/decisions.md`.

## What it is for
Somebody harasses X in a chat, closes the account before X taps "Block", and writes again as a new person. X's block then lands on the closed account. **The new account must not reach X. X must not learn that the two accounts belong together, and the other person must not learn that X blocked them.**

## Build (tests first): section 4.2 is exact; follow it
1. **Line-blocked**, one SQL fragment next to `blocked` in `db.ts`: it counts only for the person who acts or would be shown something, and only if the two are not connected. Used in discovery, profile and the creation of a request.
2. **Held requests:** own small migration (tell me its number in your first answer; 030 if it is free), `held boolean NOT NULL DEFAULT false`. The recipient is left out for good, whatever the status: event, push, list (inside the SQL, because of LIMIT 200), and both checks of an action.
3. X's side is the same in status, body, events **and time** with and without the late block.
4. README: before a rollback past S4, pending held requests are set to `expired`.
5. Look for further places that show or count requests or people: the badge and the counters, the push text, the clean-up of requests, `endRequestsOf` (a held one ends too, but its recipient gets nothing), the seed. List them in your first answer.

## Limits
- About 320 lines with tests. `friends.ts` and `profiles.ts` are not critical paths, but this slice is reviewed as CRITICAL.
- Not in this slice: talk requests (T-041 S6), hiding without a sign-in (S6), the app, `packages/shared/**`.
- No existing test gets weaker; each changed one goes into the text with the old rule, the new rule and the reason.
- Checks as in S3b: single files while you work, independent ones side by side; the full backend suite once, **after asking me**; `bash scripts/check.sh`. WIP commits stay local; push once, when all is green; no pull request; text into `data/pr-t048-s4-body.md`.
- Commands as in D-331: Write and Edit tools for files, short plain commands, no heredoc. No `git fetch`, no install, no `shipctl report`. Nobody pushes to `main`, force-pushes or deletes a branch.

Finish with a short message: head, base, lines, what each test proves, results, open points.
