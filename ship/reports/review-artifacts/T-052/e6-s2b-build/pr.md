## S2b profile erasure

Migration 044 adds `used`, `profile_erased_at`, `erased_at` and a partial index for unfinished accounts. The database enforces the cleared profile shape and the order of the two marks. The profile step waits until both the stored line's clock and the current statement clock are 672 hours past the earlier of the account close and deletion request. It takes the account-status key and rechecks eligibility in the single bounded update. S6 will wire the step into the erasing job.

The update records profile and request activity from the old row and the same statement's request snapshot. It only raises `used`. The replacement question and limit use that lasting mark alongside the current evidence. Reports count only while they are kept, and a closed account's declines still do not count. The README describes the call-fact copy and its refresh on call deletion (F-T-052-1241).

### Migration and existing account writers

- Before writing 044, the reset probe applied all migrations through 043, listed every constraint on accounts, then successfully applied all six accepted reset values to both a closed and a suspended row. The two checks directly relevant to the fixed values are the age-assurance vocabulary and the revision range starting at 1. No older check was loosened.
- The ALTER takes Access Exclusive on accounts. Adding nullable columns and the constant default, and dropping the standalone terms NOT NULL, require no heap rewrite. The new validated checks read the filled table. The partial index build also reads the account table and writes the index. The existing transaction retains the table lock through both statements.
- Closed-account writers in registration update handles or lineage. The privacy check leaves those fields available. Staff lift can close a deleted barred account and clear the bar fields. The profile update preserves the status and never assigns it, so the `AFTER UPDATE OF status` notice from migration 005 does not fire. The real staff lift is exercised after erasure.
- The new lock order is the exclusive account-status advisory key, then the implicit account-row write from the UPDATE. The contention test holds that same key on another transaction and expects the step's short lock timeout. Existing account inserts name their fields and use the new defaults.

### Test changes after the red commit

- `src/email-confirmed-at.test.ts`, “finds no writer in the sources”, gets one exact exception for the existing scan to remove the profile step's clearing fragment once. The two earlier reads and the scan's assertions are unchanged. A second writer in the same file still fails the scan.
- The profile suite's red adapter returned false for the absent step. The green suite calls `eraseProfileStep` directly. The readiness, no-op, lock, shell, and field assertions still require the same outcomes.
- The red before-usage assertion used the expected value as a fallback while the production query was private. The green assertion calls `accountUsage` before erasure and compares its real answer and count with the original expectation. The after-erasure and after-report-deletion assertions now call the same function directly. Their expected values are unchanged.
- The fixture now uses authentic account ID shapes for the staff lift. The lift and preserved-shell assertions are unchanged. The declined-while-barred case also checks that a later lift leaves the stored answer but removes it from the live count.
- The replay assertions still require a false result and an identical stored row. The row is compared first so the downward-usage fault identifies the changed value. The constraint assertions still require code 23514 and the same named constraint. Their failure messages now name the attempted assignment.

### Faults

| Planted fault | Red test and diagnostic |
| --- | --- |
| Statement clock alone | Waits for the line. The step returned true while the line was behind. |
| Stored line alone | Waits for the database clock. The step returned true while the actual clock was behind. |
| Later of the two ends | Uses the earlier end. The step returned false in the eligible cases. |
| Read profile activity after the reset | Recent count for a seen profile changed from 1 to 0. |
| Replay lowers stored usage | The replay row comparison received `used = 'no'` in place of `'reached'`. |
| Skip the status key | The contention case resolved true while the other transaction held the key. |
| Omit the bio check | The assignment `bio = 'text'` succeeded on an erased profile. |
| Additional email writer in the same file | The exact source scan named `safety/erase/profile-step.ts`. |

The tests-only commit was `5740a314`. All 18 cases failed against the pre-step behavior and schema. Fault logs and the verification command are in this directory.

The final scoped command passed 1,570 tests in 107 files with two workers and no filesystem module cache. The S0 scan reported 73 lock sites and zero violations. Typecheck, lint and the staged whitespace check passed. The full server suite belongs to the orchestrator.

Implementation head `f8c48e076e29b77b95af4f5c5c03cff5cc1b4a2f` was pushed to `agent/T-052-s2b-profile-step`. Both assigned test databases were dropped separately and verified absent.
