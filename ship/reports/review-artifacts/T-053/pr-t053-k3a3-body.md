## T-053 K3a3: what staff read is true

Repairs of the reviews of K3a (PASS) and K3a2 (FAIL, two MAJOR). From `3e2a2b42` to `6b9ad9cc` on `agent/T-053-k3a3-true-words`. No migration, no contract change, no package.

The brief said to cut past 420 lines, points 1 to 4 and 8 first. This is that cut: 314 lines added, 57 removed.

| Finding | What changed | Test (`truth.test.ts` unless said) | Fault |
|---|---|---|---|
| 336 MAJOR | A handle is that of the living account; with none it is null. No `closed.acct_…` name comes out | "shows the handle of the living account" | `handle-of-named-account` |
| 337 MAJOR | One function, `standing`, says status, handle and "deleted by the person" for a report and for "in force now": the living account, else the newest | "says deleted by the person…", "over random histories" | `newest-not-first`, `deleted-never`, `whole-phone` |
| 338 | `others`: reports, other people, by this reporter, closed as no breach and as false | "counts the other reports apart" | `own-reports-as-others` |
| 339 | `friendship` with since and until, the one with the living accounts first | "shows a friendship with its end" | `friendship-order`, `friendship-end` |
| 340 | A call of which nothing is stored is `not_stored`; the report opens | "opens a report whose call…" | `call-not-stored` |
| 342 | A no is written only for a report that is there and raises the question | "writes a no only…" | `no-for-any` |
| answer 3a, changed | A block against the reader raises no question | "does not ask because…" | `block-against-asks` |
| 326 | "In force now" chooses its ten, then counts. **No timing test yet** | none | none |
| 328 | With no report kept, whether a reporter has blocked is null, not no | `read.test.ts` "lists every suspension" | `blocked-not-known` |

The tests were committed red first (`55ea3fe6`, 8 of 8 failing). The 11 faults run from `data/t053-k3a3-faults/vitest.config.mjs` (not committed); each printed `APPLIED` and turned a test red.

### Not in this cut
321, 322, 323, 324, 325, 327, 341 and the timing test of 326.

### Choices to check
- The route refuses some registrations after several on one phone (400). The random histories leave such a step out and require more than 8 replacements in all.
- Interests, languages and account age stay those of the account named in the report; handle and status are the living account's.
- "In force now" asks for each of its ten people in turn, inside the 2 s budget.

### Results
At `6b9ad9cc`: full backend suite in `yaarian_k3_test` 2926 passed, 10 skipped, 201 files (637 s). Lint, typecheck and `scripts/check.sh` pass.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
