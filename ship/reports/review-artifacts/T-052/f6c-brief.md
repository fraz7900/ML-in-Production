# F6c: the line, the step and the queue of the erasing job (T-052 E6, second half of the repair)

Part of: the erasing of old chats for the first small test (`docs/project-map.md`). Branch `agent/T-052-f6c-line-step-queue` from the head of F6b (in my message). CRITICAL (`safety/**`). Read what `f6b-brief.md` beside this file names, above all `data/reviews/t052-{f1,f3,f6}-astra-r1.json` and `ship/reports/review-artifacts/T-052/f1f6-astra/` in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only).

**First commit: the reproductions as red tests.** Then:

| Point (F-T-052-) | What must be true afterwards |
|---|---|
| 598 (MAJOR) | A clock that is set back in the middle of a round erases nothing too early. A chat is erased only if its end lies before the line AND at least 48 hours before the clock of the database AT THAT STATEMENT. One expression, used by the list of due pairs, the delete, the count and the last update. The rule for reports (refused where `ended < line`) does not change |
| 546 (MAJOR) | The new line is worked out AND written inside the database; no JS `Date` in between, so no microsecond is lost. Moving by exactly 24 hours twice in a row is allowed |
| 578 (MAJOR) | The transaction of one step takes at most 1 second in all, its COMMIT included: each statement gets only the time that is left, through an option of `transact` that only this step uses (PostgreSQL 16 has no `transaction_timeout`). No time left: roll back. An answer to COMMIT that is lost counts as failed, and the step can be done again without harm; a test shows it |
| 602 (MAJOR), 590, 591, 608 | One list for each minute, used up pair by pair with the checks inside the step, instead of a scan before each step. A pair that failed goes behind ALL others, ranked before the limit and not inside the page, also when more than 50 fail and over many rounds. What is remembered about failed pairs has a fixed upper bound. Measure before and after with 3,000 due chats, and with 20,000 and 100,000 friendships: time of the list, chats in one 10-second round, p95 of a reading beside it |

**Do not change:** `ended`, the 24 hours after which a human must look, `ERASING`, the words of F6b, migration 042, the contract, `packages/shared`.
**Faults, one by one,** at least one for each condition you add (each of the four places without the second half of the rule; the line through `Date`; the time left not passed on; COMMIT without a limit; the rank after the limit; the memory without a bound), vitest's file cache off, proven loaded, taken back, in a table.
**Size:** about 150 product lines; past 220 stop with a cut.
**Checks, rules and commands:** as in `f6b-brief.md`; test database `yaarian_f6c_test`. No older test is changed without my yes: name file, line and reason first. A measurement takes about a minute; longer only if the answer needs it. Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`. Text `data/pr-t052-f6c-body.md`, "not verified" first.
Read-back first (five lines), then wait for "go".
