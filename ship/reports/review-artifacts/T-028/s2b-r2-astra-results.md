# T-028 PR 83 Astra round 2 delta review

Reviewed 05e9730..31fdb49d4d1defc203281553de57b334983c97b9. The intermediate commit 2a59651 has parent 05e9730 and touches only the two test files. The next commit changes only the confirmation handler. The fix brief was read at 872d0f1. The design at 1b0358e specifies 429 and 500 on lines 93–94 and schedule 901 on line 186.

## Checks

In a clean head export under the review scratch directory, from projects/yaarian, npm ci --ignore-scripts, npm run typecheck, npm run lint and YAARIAN_DB_TESTS=1 npm run test:m1 passed after allowing registry and local stack access. Shared 266 passed, backend 139 passed, mobile 250 passed and 15 todo. npm reported 23 moderate advisories on the unchanged lockfile. git diff --check passed. Review scope was the requested Yaarian checks.

## Replay instructions

Use separate disposable git archives of projects/yaarian for 05e9730, 2a59651 and 31fdb49, with the same locked dependencies and shared build. For each revision, run the migration and receipt suites with YAARIAN_DB_TESTS=1. From the archive root run python3 -B on s2b-astra-identity.py with s2b-astra-probes.ts adjacent. With the route restored, run YAARIAN_DB_TESTS=1 npm test -w @yaarian/backend -- src/identity.test.ts -t '100[234]' from projects/yaarian. Finally run python3 -B on s2b-astra-check.py from the archive root. It creates 013_later.sql and 999_noop.sql in succession. The replay log records exit codes, selected test results and assertion messages. The identity file includes the committed tests and the saved probes, so matching IDs can run twice.

## Findings

All four fixed. No new issue in the delta. The migration test replaces snapshots with explicit values for all 13 account, six friendship and two consent columns, verifies initialization and still runs migrations twice. Schedule 901 retains its delivery fence, conflict and fresh revision assertions. It adds equality with the receipt captured at issuance and compares persisted revision, value and generation around the 409. No test was weakened or deleted.

| Check | 05e9730 | 2a59651 | 31fdb49 |
| --- | --- | --- | --- |
| Migration and receipts without mutations | 25 passed | 27 passed, only 1003 failed | 28 passed |
| 1001 reset three fields | missed | detected | detected |
| 1001 later 013 and 999 migrations | 999 collision | both passed | both passed |
| 1002 reseal at dispatch or authorization | missed both by original suite | detected both | detected both |
| 1003 rate store rejects | saved probe got 503 | got 503 | got 500 |
| 1003 count 61 | no dedicated test | 429 | 429 |
| 1004 settings accepts revision mutant | missed | detected HTTP 200 | detected HTTP 200 |

Only 1003 requires a production change. The other three findings were test coverage gaps and turn red with their mutations. The tests-only settings and authorization-time mutation runs also include the independent 503 failure. At head, each mutant fails for the intended reason in isolation. All seven selected tests including the original saved probes pass after restoration.
