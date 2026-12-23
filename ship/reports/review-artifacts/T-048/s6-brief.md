# T-048 S6: whoever has no sign-in is no longer shown to strangers

You built S1 to S4b. First answer in at most ten lines: what in section 5 does not fit the code, how you write the one condition, which existing tests turn red (**the design asks for one full suite on a first version before this is fixed: ask me before you start it**), and the size; then STOP until I reply.

- **Base:** new branch `agent/T-048-s6-hidden-without-sign-in` in your folder, from `ad974aec`. S4 and S4b are under review; if a finding changes them, you take that in later with a merge. No fetch. A blocked git command: report the code and WAIT.
- **Read in the main checkout:** design `ship/reports/review-artifacts/T-048/design.md` (revision 3), section 5 (all of it), 4.2, 9 (S6), 10; D-345, D-349, D-350 in `ship/decisions.md`.

## What it is for
An account whose owner signed out, or whose sign-in ran out, still stands in the list of people, and strangers write to somebody who can never answer. **After S6 strangers no longer find it. Its friends notice nothing, because for them a sign-out must not look like a block.**

## Build (tests first): section 5 is exact; follow it
1. One condition, one SQL fragment: the other account has a sign-in that has not run out. Used in discovery, profile and the creation of a request (`checkCreate`).
2. **The same exceptions in discovery and profile:** friends, and the two people of a pending request. **A held request counts as pending here**, otherwise X could tell a held one from an ordinary one when S signs out.
3. The refusal is the same 404 as for unknown, blocked and closed.
4. `seed.ts` gives its 32 sample profiles a sign-in whose token nobody has: random, only its digest stored, never printed.
5. README: what strangers and friends see after a sign-out; the two accepted limits of section 5; a sign-out that the server did not hear of changes nothing until the year is over.

## Tests (section 9, S6)
Signed out, and run out: gone from discovery and profile, a new request gets 404. A friend's discovery, profile and chat, and those of a person with a pending request, are the same before and after. X's view of a signed-out S is the same with a held and with an ordinary request. Discovery pages: no gap and no repeat at the cursor when somebody signs out between two pages. Measure the discovery query with some thousand accounts, with and without the condition (`EXPLAIN ANALYZE`), and put the numbers into the text.

*May change:* tests that insert accounts by SQL without a sign-in and then look for them. Change the shared helper rather than each test, if there is one. No existing test gets weaker; each changed one goes into the text with the old rule, the new rule and the reason.

## Limits
- About 150 lines without the mechanical changes of existing tests. Reviewed as CRITICAL.
- Not in this slice: the app and its words (S5a), talk requests, `packages/shared/**`, a new migration (if you think an index is needed, tell me first).
- Checks as in S4: single files while you work, independent ones side by side; the final full backend suite once, after asking me; `bash scripts/check.sh`. WIP commits stay local; push once, when all is green; no pull request; text into `data/pr-t048-s6-body.md`.
- Commands as in D-331: Write and Edit tools for files, short plain commands, no heredoc, no `sed -i`. No `git fetch`, no install, no `shipctl report`. Nobody pushes to `main`, force-pushes or deletes a branch.

Finish with a short message: head, base, lines, what each test proves, results, open points.
