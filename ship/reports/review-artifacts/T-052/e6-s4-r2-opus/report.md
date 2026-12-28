# T-052 E6 part 2, S4 (consent step), round 2, Opus

Head `f0db268b9b9f06368e852e904524d5854a15fdbb`, round-1 head `fada9b4e725cb9d490c8f169477f31b415619ee1`.

**Verdict: PASS.**

- F-T-052-1340 (MAJOR), 1341, 1342: **fixed**.
- F-T-052-1640, MINOR, new, open: the test of the strange lock chain passes also for a helper that no longer checks the chain.

## Answers to the brief

1. **A false `erased` or `nothing_left`, or half of the last act:** not found. The clock went back 2 hours after statement i and came
   forward after statement j, for all 28 i < j from the due question to the final one, on three kinds of pair (84 schedules). After
   `erased` or `nothing_left` nothing was left; after `not_due` or an error every row still had its old transaction id. In the batches a
   clock that moves gives a right `deleted_batch`, `not_due`, or 23503 with everything rolled back. The line is part of the same
   "due" condition; the older test in which it passes the pair in the middle of a call is green. Other sessions: every product writer that
   can add a row or set a column holds the pair key, which the step has exclusive. The notice job does not, but only updates.
2. **A right erasing that fails for ever:** not reachable today. All that the question counts, the step deletes or empties (the older test
   leaves each table and column behind in turn, and the step takes each). A row that comes back in the middle gives `not_due` once and is
   taken by the next step. If something could not be deleted (a test trigger that keeps the row), the step answers `not_due` each time, on a
   pair that IS due. So the word then means "nothing was done".
3. **Cost:** 18 buffer hits and about 0.2 ms on a clean pair, with 20,000 pairs and 100,000 operations in the tables, index reads only. The
   whole step on it: median 26 ms, longest 38 ms. A question made slow on purpose ended the call after 1.0 s with nothing committed.
4. **Users of `consentEraseWorkSql`:** at this head the step and its test. On `9da4d07f` also `all-queues.ts` and `last-step.ts`, both with
   the outer alias `f`. Eight outer aliases work; only `consent_erase_row` itself fails, loudly (42703).
5. **The helper:** it holds what it says, by process ids. It cannot wait for ever (poll 1 s, checkout 2.5 s). The older tests keep their
   assertions and mean the same or more. Its own new test is weak: F-T-052-1640.
6. **Faults** (planted while the module loads, each with its mark in the log):

| Fault | Result |
|---|---|
| control: final question left out, my clock probe | red, 4 of 6 |
| the question forgets the columns of the friendship row | red, 1 (clock back after the notice) |
| the question is asked only when something was changed | red, 3 |
| every error becomes `not_due` | red, 3 |
| the helper no longer checks that the second waits for the first | **green, 4 of 4**: F-T-052-1640 |

## Hints for S6 (not findings of this slice)

- The loop at `9da4d07f` takes `not_due` as "idle", moves its mark and goes on, so no pair holds up the ones after it. But a pair that is
  listed as due and answers `not_due` every minute would leave no word in the log. A word for "listed, and nothing done" would show it.
- `9da4d07f` does not have this fix yet: no final question, the old inner alias `t`, the old helper. `consent-step.ts` and its test must
  take this head's version in the merge.

## Runs (from `services/backend`, database `yaarian_t052s4o2_test`)

| What | Result |
|---|---|
| `src/safety/erase/consent-step.test.ts` | 20 passed |
| `src/safety/erase`, in two halves | 57 and 98 passed (20 files) |
| `src/lock-sites*` | 512 passed (17 files) |
| the tests with two waiting sessions, three more runs | 4 passed each |
| lint | clean |
| typecheck of the workspace | **exit 2**, 94 errors, all in `src/data/dressfix3-o/`, a git-ignored folder of someone else in this worktree; I left it |
| typecheck of the backend without that folder (`tsconfig.tracked.json`) | clean |

- My first cost run failed on my own seeding (12 s statement limit, `v-cost-head.log`); the run that counts is `v-cost-head-2.log`.
- The workspace typecheck also rebuilt the git-ignored `packages/shared/dist` from the same sources. No tracked file changed.

## Not verified

- The whole backend suite, and `src/consent` (the builder's log says green; I did not run it).
- A real change of the server's clock: it was simulated for the connection of the step, as in the slice's own test.
- The loop itself: read only.
