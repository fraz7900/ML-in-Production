# T-048 S3b: what carries over to the new account, and what ends with the old one

You built S3a (Opus PASS at `ed995c0c`, 6 MINOR; Astra follows). First answer in at most ten lines: what does not fit the code, how you cut it, and the size; then STOP until I reply.

- **Base:** new branch `agent/T-048-s3b-carry-over` in your folder: `ed995c0c`, plus a merge of `d5ca893a` (`agent/T-041-s2-schema`, brings migration 026 with `call_kind_restrictions`; it merges without conflict), plus a merge of `agent/T-048-s0-contract` (my corrected comment, F-T-048-125). All three are local branches: no fetch. A blocked git command: report the code and WAIT.
- **Read in the main checkout:** design `ship/reports/review-artifacts/T-048/design.md` (revision 3), sections 3.4 steps 5 and 9, 3.5, 4.1, 4.3, 9 (S3b); the review `data/reviews/t048-s3a-opus-r1.json` with its probes in `ship/reports/review-artifacts/T-048/s3a-opus-r1/`; D-345, D-349, D-350, D-356, D-357 in `ship/decisions.md`.

## What it is for
**A blocked person must not come back with a new account, and a person must not lose the protection of their own blocks.** And nobody can tell from their own account whether somebody closed an account or blocked them.

## Build (tests first)
1. **Copies (4.1):** `(X, O)` also as `(X, N)`, `(O, X)` also as `(N, X)`, and `call_kind_restrictions` with their end time, in the same transaction. Tests of section 9: three accounts in a row, both directions; block first, then replacement; two people replaced at once.
2. **Limit of three:** three or more **used** accounts of the line made within 30 days: 429 `rate_limited`, checked in the order of step 5, before the question. Lost replies do not count.
3. **O's pending requests end as after a block by O:** sent ones `cancelled`, received ones `declined`, held ones too, past ones `expired`, with the same events, for all people at once. Test 10 of section 9: compare everything the other person gets with a block by O.
   - Your own note: a received request that now reads `declined` would make an unused account look used in the limit of 2. Keep at closing whether it was used, or read it another way; tell me which in your first answer. A new column needs a new migration number: say so before you write it.
4. **From the review:**
   - 121: take the reviewer's test A1 into `replace.test.ts` (a ban by plain SQL during the replacement).
   - 122: waiting replacements must not use up the database connections. At most two replacements at a time take a connection; the others wait without one, inside the same 5 seconds, then 503 (look at `Admission`, which does this for sockets). Take B3 as the test: an uninvolved person and a first registration are answered normally.
   - 123: README: a ringing or running call is not ended until T-041 S5, and a friend who accepts gets 409 `suspended`.
   - 124: the scan also refuses an exclusive two-value key `($1, $2)` outside `lockPairKeys`.
   - 126: one test that the 5 seconds hold for all attempts together; another letter case in one of the five repeats; README: 503 also when the account changes under the replacement three times.

## Limits
- About 400 lines with tests is the aim. If it grows clearly beyond, 122 and 124 become a second small branch on top: tell me first.
- Not in this slice: late blocks and held requests (S4), hiding (S6), ending calls (T-041 S5), the app, `packages/shared/**`.
- You may weaken no existing test. Each test you change goes into the text with the old rule, the new rule and the reason.
- Checks as in S3a: single files while you work, independent ones side by side; the full backend suite once, **after asking me**; `bash scripts/check.sh`. WIP commits stay local; push once, when all is green; no pull request; text into `data/pr-t048-s3b-body.md`.
- Commands as in D-331: Write and Edit tools for files, short plain commands, no heredoc. No `git fetch`, no install, no `shipctl report`. Nobody pushes to `main`, force-pushes or deletes a branch.

Finish with a short message: head, lines, what each test proves, results, open points.
