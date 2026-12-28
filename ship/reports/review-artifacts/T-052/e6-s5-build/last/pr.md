# T-052 S5 — erase terminal friend calls of permanently ended pairs

Branch `agent/T-052-s5-call-step`. Head `938cfa68522051c42415e83771f3d740f80777a6`. Diff base `cf570e02fc68e355734e899a37ab659db66f7bc6`, after merging T3 `24f89a4afa24eb4d56bc6faf30f04ff5bf4f09c6`, T2 `65dbf8e250c9d0dd399e260ff8566c3259f2557a`, and S2a `4a271561ee249080401f25be70235ce1a3e04e5a`. The diff adds 355 lines and removes 16.

Adds the unwired call step for S6. Each transaction takes the exclusive pair advisory key, checks the shared due expression, locks at most 50 terminal friend calls, checks due in each DELETE, and deletes participants before calls. Calls with unsettled cleanup, provisioning, or pending LiveKit inbox work remain eligible for a future pass after that work completes. The result distinguishes a deleted batch, no work, a pair that is not due, room work, and exhausted lock retries. Reports retain their four call facts through the existing S2a trigger. The step preserves the call reference that T3 needs to close a late room by name.

If PostgreSQL reaches the one-second budget while running a statement, `eraseCallStep` rejects with SQLSTATE `57014`. The transaction helper rolls back that attempt and preserves the original cancellation error. S6 should catch it at the per-pair boundary, defer the pair to a later pass and continue to the next pair. It should count neither a deleted batch nor a completed pair and should never convert this to `waits_for_room`. The two-attempt policy is for `55P03` and `40P01` only. The client-side transaction or query deadline can also reject without a SQLSTATE. Where commit is uncertain, S6 can safely re-read remaining work on a later pass.

Token precheck resolves whether the call is still known in the first statement. The existing read and action prechecks also use one statement. `ERASING=all` remains refused pending S6. The separate F-T-052-1261 test commit restores an unanswered friend call reported by the callee.

## Measurements

The supplied probe rotated old, erased, and never-issued IDs across 3,000 turns on localhost. All replies were 404. Medians are in milliseconds.

| Route | Half | Old | Erased | Never issued |
| --- | --- | ---: | ---: | ---: |
| Token before | 1 | 6.851 | 4.617 | 4.646 |
| Token before | 2 | 5.032 | 3.401 | 3.457 |
| Token after | 1 | 2.163 | 2.087 | 2.068 |
| Token after | 2 | 2.846 | 2.868 | 2.743 |
| Read | 1 | 5.079 | 4.811 | 4.830 |
| Read | 2 | 3.608 | 3.452 | 3.369 |
| Action | 1 | 3.300 | 3.217 | 3.205 |
| Action | 2 | 3.688 | 3.442 | 3.475 |

On a 100,000-row fixture, selection of 50 calls took 2.785 ms for a 5,000-call pair using the call primary key and 0.953 ms for a 120-call pair using `calls_friendship_id`. The fixture had empty room-work tables. The raw plans and real report-purge cycle test are in `probes.log`. The cycle test places the report order opposite to the order of the eraser, then observes the new transaction after the lock timeout and the successful commit.

## Final checks and limits

- The requested scoped Vitest run passed 1,637 tests in 110 files with `--no-fsModuleCache` and one worker. Backend typecheck and Yaarian lint passed with the existing `src/data` copies excluded. The S0 lock inventory reported 75 sites and zero violations.
- The supplemental `boundaries.probe.test.ts` run logged 7 passes and 3 failures in `boundaries.log`. Both report and block orders, both occupancy schedules, and the signed webhook after the final DELETE passed.
- The webhook-first setup observed `waits_for_room` for the overlapping step and a 204 for the webhook. The probe failed by demanding deletion on the immediate next step after `retryInbox`. The `room_started` path queues detached cleanup, and the probe did not wait for or drive `room_cleanup` separately. The log does not show that the call became deletable afterward.
- The killed-session probe reached `57P01` and found all 120 call rows still present, then failed at the participant count. The `57014` probe observed that SQLSTATE and found the call row still present, then failed at the participant count. Both fixtures used a declined ring without minting room tokens, so the seed held no participant rows. Those runs do not demonstrate participant rollback or successful resumption in the failed probes.
- The three failed probes were left as run. I did not run the full backend suite, workspace-wide typecheck, or repository-wide `scripts/check.sh`, which invokes dependency sync. The scoped backend checks above were my runs.

## Changes since the red commit `b58aaf5e`

- Added the required `calls.created_at` to the seed INSERT. The initial fixture violated the schema before reaching an assertion.
- Aged the barred account with the timestamp trigger disabled inside the fixture transaction. The trigger otherwise restores the previous timestamp, so the test did not exercise a suspension older than 48 hours.
- Added one eligible call to the mixed room-work fixture so that omitting cleanup would stall a deletable call and omitting inbox would delete too many. Also checked ringing as well as accepted, and checked that T3 leaves no pending inbox work after confirming room absence. Filled in the inventory sweep's service fields and used `RoomInfo.metadata` to match the test stub types.
- Temporarily relaxed the kind/friendship check in the isolated schema and bound the seeded practice and open rows to the ended pair. This makes the kind predicate independently testable. The test restores the row shape and the constraint on exit.
- Added real report-purge overlap in both orders. Before releasing the held report rows, the test observes both blocked connections in the suite's schema.
- Made the simulated FK violation name the real cleanup FK. Unexpected FK errors must still propagate.
- Added a real call-row wait that moves the line between the initial due check and the participant DELETE. A row trigger detects any attempted participant deletion after the line moves.
- Registered `lockErasePair` as a `db.ts` exclusive two-integer advisory helper and added its calls to the lock inventory. The `lock-sites.test.ts` assertion inventories both the helper call and the subsequent call-row lock in S5.

### Assertion changes after `b58aaf5e`

- Mixed room fixture gained `deleted_batch` with `deleted: 1` before the wait check. With one independent eligible call, skipping cleanup stalls that call and skipping the inbox deletes too many calls. The existing wait and before/after row comparison still cover the four guarded calls.
- The same fixture gained `waits_for_room` after changing the live call to `ringing`. The existing wait had covered an accepted call only.
- The sweep case gained a zero pending-inbox row count for the erased room. A close call alone does not prove the inbox reached completion.
- The purge case was added in both orders. It requires each report creation to return 204 to establish both trigger targets, observes two waiting sessions to establish overlap, checks the purge deleted two reports, checks erasure committed two calls, and checks zero call and participant rows and two surviving refs. Each count checks a separate outcome of the two transactions.
- The scope test retained all four assertions and moved them inside `try/finally` so fixture cleanup also runs when a fault makes the test red. They still check `retry_later` under the held pair key, two surviving participants while the key is held, exactly one deletion across the two steps, and byte equality for kept rows. The last assertion now includes practice and open rows deliberately attached to the target friendship, so it independently checks the kind predicate.
- The new line-during-wait case expects `not_due` and two untouched participants after another session moves the line. Its row trigger fails the test if either participant is visited by DELETE, even if the eventual result would roll back the mutation.
- The 120-call, clock and cutoff, suspension and deletion, and injected-error assertions kept their original expectations. The suspension test now actually presents a 49-hour-old bar, and the fake `23503` now identifies the real room-cleanup FK.

## Planted faults

Each run logged the loaded source mutation in `fault-*.log`. The production source and commit were left intact.

| Fault | Red test | Observed failure |
| --- | --- | --- |
| Clock alone | End 49 hours ago, line offset −50 | `deleted_batch` instead of `not_due` |
| Line alone | End 47 hours ago, line offset +24 | `deleted_batch` instead of `not_due` |
| Suspension treated as permanent | Keeps a suspended pair until deletion | `deleted_batch` instead of `not_due` |
| Omit kind | Takes only this pair’s friend calls | Saved rows for the practice and open calls were missing |
| Omit cleanup | Waits for outstanding room work | `waits_for_room` instead of deleting the one independent call |
| Omit pending inbox | Waits for outstanding room work | Deleted two calls instead of one |
| Delete calls first | Takes 50 at a time | PostgreSQL rejected the delete with `call_participants_call_id_fkey` |
| Omit due from participant DELETE | Rechecks due after a call-row wait | The test trigger raised `participant deletion reached` |
| Omit due from call DELETE | Line moves after participant delete | `deleted_batch` instead of `not_due` |
| Omit retry | Handles `40P01` atomically | `retry_later` instead of `deleted_batch` |
| Omit pair lock | Takes only this pair’s friend calls | Deleted a call while the test held the shared pair key |
| Count a callee report as an answer | F-T-052-1261 unanswered friend call reported by the callee | Stored `true` instead of `false` for `call_answered` |
