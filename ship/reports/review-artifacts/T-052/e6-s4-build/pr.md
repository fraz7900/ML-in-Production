feat: erase what an ended pair left about call consent (T-052 S4)

Head: `fada9b4e725cb9d490c8f169477f31b415619ee1`. Base of the diff: `e154f96b` (the merge of S1 and T1).

## What it does

`services/backend/src/safety/erase/consent-step.ts`: `eraseConsentStep(pool, friendshipId, processEra)`, one bounded
transaction per call for one friendship. It deletes consent operations by 500, then writers (only those with no
operation left) by 500, then in one last transaction the owners, the consents, the pair notice and the consent columns
of the friendship row. It runs only for a pair that ended for good, by the erase line and the database's clock
(`dueForChatEraseSql`), takes the era row and then the pair key exclusively, and has a 250 ms lock timeout and a 1 s
budget. `consentEraseWorkSql` says whether a friendship still has something for it, from the same list as the step.

**Nothing calls it yet.** `ERASING=all` stays refused; the loop, `check` and `dry-run` learn of it in S6.

`consent/era.ts`: a raise of the era now moves the generations only of friendships that still have `consent_owners`
rows. Migration 018 gives every friendship both owners by a trigger, so only an erased pair has none, and it keeps its
zeros. Living pairs, and ended pairs not yet erased, move on as before.

## Guards that look double

**"Due" is asked twice.** Once right after the pair key, before anything goes, and again inside every statement that
destroys something. Each statement reads the line and the clock for itself, so without the first question a pair that
became due in the middle of a call could lose only a part of its last group (found by the builder, red in `102d313a`,
fixed in `fada9b4e`).

- The statements' own question taken out alone: **all 12 tests stay green**. Once the first question said yes, the pair
  stays due while the line and the clock only move forward. It is kept because the task asks that every destroying
  statement ask for itself, and so no statement depends on a check elsewhere.
- The first question taken out alone: 2 red. Both taken out: 2 red.

**A writer goes only with no operation left** (`NOT EXISTS`). Taking it out turns no test red, and no test reaches it:
operations are always deleted first, under a key that keeps every writer of operations out, so none can appear between
the two statements in the running server. It stays because deleting a writer deletes all its operations with it, so
this is what keeps the bound of 500 true by the statement itself and not by the order around it.

## Size

446 added lines (step 81, era 3, tests 362); accepted up to 460.

## Tests

`safety/erase/consent-step.test.ts`, 12 tests on real connections. Checked on the head: `src/safety/`,
`src/consent*`, `src/calls/`, `src/staff/`, `src/lock-sites*`, `src/t1-*`: 102 files, 1482 passed, 3 skipped;
lock-site scan 73 sites, 0 violations; `npm run typecheck` and `npm run lint` clean. Longest single transaction with
1,100 operations: 13 to 28 ms over the runs.

Not run by the builder: the whole server suite, the other workspaces' tests, `bash scripts/check.sh`.

## For S6

- The loop passes `config.CONSENT_ERA` as `processEra`; a stale process erases nothing and gets a 503.
- The name `dueForChatEraseSql` no longer fits (not renamed here).
- The README's restore section says a raise of the era moves receipt generations forward. That holds today; once S6
  runs the step it will not hold for erased pairs, so the sentence changes then.

No migration, no package, no change in `packages/shared`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
