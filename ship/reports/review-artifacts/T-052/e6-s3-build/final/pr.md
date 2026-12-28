## T-052 S3

Friend requests become unknown at the stored erasure cutoff. Lists omit them, actions return the standard 404 before and after the pair-key wait, and request changes never queue an update for a row already unknown at the time of the statement. Staff rereads apply the same cutoff, and discovery retains its existing unexpired-pending lookup.

The deletion step handles one due request per transaction. It takes no advisory keys, locks only account rows with evidence to save, and uses NOWAIT for those rows and the request. The final delete rechecks the stored line and database clock. A zero-row delete rolls the marks back. Profile erasure shares the same monotonic mark expression. The step is available for the S6 loop integration.

Migration 046 adds the all-status `(expires_at, id)` index. On the same analyzed 100,000-row fixture, candidate selection changed from sequential scan plus sort (5.328 ms, 1,334 buffer accesses) to index scan (0.062 ms, six buffer accesses). The sweep selected the existing partial index in both plans. The final measurement erased 800 of 10,000 due requests in ten seconds. The earlier run erased 672.

The head is `8c3827630bce837a49372b9af74244a0473169e6`. The merge base is `ef0b726af9203f2bae7fdfe6f66ea7a8c257c91e`. The final diff has 350 added lines, including tests and no lockfile changes. The old-server test still waits at the accounts lock during migration 029. Its helper schema provides only the cutoff to the older fixture. The historical table rewrite was applied in memory and made the real account read return zero rows, triggering the route's historical 401, which today's session recheck turns into 503. The assertion is `expected 503 to be 204`.

The test “retries a concurrent deletion of a different due request sharing an unmarked account” parks the first step after it locks the accounts, confirms the marks are all unset, and moves the other due request to the head of the order. The second step returns `try_again` while the first remains open. Both rows are then erased, and the younger unrelated row matches its byte content before the two attempts.

## Checks

- Auth passed, 338 tests. The final focused S3 suite passed, 34 tests.
- The scoped run passed 1,832 tests. The wiring test hit `consent_era_behind` in the shared default database and passed alone with a scratch preload pointing its pool at the assigned S3 database.
- Typecheck passed. Lint passed with untracked scratch under `projects/yaarian/data/` excluded.
- The real-connection schedule passed for sweep, block, closing, profile save, replacement and acceptance in both orders. The restart check passed after killing the worker after mark update, delete and commit.
- The full backend suite and repository-wide Python gate were outside this build's verification.

## Faults

| Fault | Assertion that went red |
| --- | --- |
| Stored line only | The 47-hour candidate was reported due |
| Clock only | The 49-hour candidate was reported due while the stored line remained at 50 hours |
| Final delete omitted the cutoff | The step reported `erased` after the cutoff moved back |
| Mark after delete | The sender's used flag and recent count fell |
| Lower the existing mark | The recipient fell from `reached` to `no` |
| Count a held request for its recipient | The recipient got `reached` |
| Raise only the sender | The accepted recipient's used flag and recent count fell |
| List omitted the cutoff | A request at 49 hours after expiry appeared in the list |
| Second action read omitted the cutoff | The action returned 409 after crossing the line while waiting |
| Missing action row unchecked | The vanished-row action returned 500 |
| Late event sent | The sweep queued an extra update for the old pair |
| Historical migration rewrote accounts | The real block request returned 503 instead of 204 |

## S6 scheduling

The oldest row can hold up every later row because the current step picks the oldest on every call. Give each pass an in-memory cursor over `(expires_at, id)` and a way to process an explicit candidate, advance past a request after a bounded number of `try_again` results, and revisit skipped work on the next pass within the same ten-second budget policy. Keep the late check over all retained rows so repeated contention remains visible without logging identifiers or counts.
