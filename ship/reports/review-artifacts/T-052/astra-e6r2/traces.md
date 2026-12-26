# T-052 E6 revision 2 evidence at 15a85acf

Run once in a fresh dedicated local test database from projects/yaarian/services/backend in this order.

    NODE_ENV=test YAARIAN_TEST_DATABASE=yaarian_astra_e6r2_test timeout 20s ../../node_modules/.bin/tsx ../../../../data/e6r2/check.mts
    NODE_ENV=test YAARIAN_TEST_DATABASE=yaarian_astra_e6r2_test timeout 20s ../../node_modules/.bin/tsx ../../../../data/e6r2/orders.mts
    NODE_ENV=test YAARIAN_TEST_DATABASE=yaarian_astra_e6r2_test timeout 20s ../../node_modules/.bin/tsx ../../../../data/e6r2/drop.mts

The first script applies the real migrations. The second relies on that schema. All data are synthetic. These simulate selected design steps. They do not implement E6.

Observed output

    staff before you_know_them
    staff after shown
    present in snapshot false created after snapshot false
    lift without 038 done active
    lift with 038 done closed
    synthetic receipt sampled after clearing true
    after sign out false
    after restoring just that row, no closing true
    other eraser waiting on account row 1
    registration read after both { used: 2, must_ask: true }
    refs pruned while pending 1
    still pending 1
    absent

The first cleanup exceeded a 3s statement limit. After a tool interruption the idempotent 14s version verified absence. No connections or processes were killed.

The use check models only two monotone updates for different pairs with a common living account and a final read under its real status key. The wait count was observed, not guaranteed by the delay. The retired-id check models the reference at its pruning age, with the two named exclusions. The session test copies a row back, not a whole backup. No real journal, disk fault, restore, era transition, LiveKit session, linked registration or HTTP run.

## Reproduction schedules

Database observations are marked by script name. All other steps are design counterexamples or proposed implementation tests.

### F-T-052-360 at line 134

orders.mts removed one eligible reference with one pending event. Retire a call, receive room_started, keep LiveKit unavailable through retirement +30d, prune without reports or attendance, retry. Both calls and call_refs are absent, so the pending event is unknown.

### F-T-052-363 at line 169

Copy through n at minute 0. Disable only the copier. Confirm deletion n+1 at minute 1 with healthy local beats. Lose host at minute 8. Recover the minute-0 backup and matching copy. No replay, D returns.

### F-T-052-364 at line 181

Backup n, close n+1, copy successfully. Select an earlier complete copy ending at n with matching beat, raise era, run command. Same id, chain, count and beat pass. No line closes D. Unlike line 345 the era was raised.

### F-T-052-366 at line 197

Back up suspended, delete, lift. Replay both lines under suspended branch. endForBarred never closes the row and a second 038 conflicts. Separately back up suspended, lift normally, replace. Replay against suspended. Without 038 a later lift reactivates the replaced id, with it staff see a false deletion. check.mts exercised both actual lift outcomes.

### F-T-052-367 at line 205

Backup between closing and erasure with no subsequent beat before shutdown. Restore after day 30, raise era for command, interrupt before step 5. A process with previous config sees equal beats, lines and old era. Nothing in the start table refuses it. Also test interruption after replay reaches the file tip.

### F-T-052-368 at line 40

Send just before block or deletion. Erase at hour 672. Move database time back 25 hours. A blocked twin now accepts a report at age 647h while the deleted twin has no message. The pre-erase check had passed.

### F-T-052-370 at line 127

Confirm a mutual offer, leave room_cleanup unresolved through day 31. Drop consent children and empty opener as specified. consent/confirmation.ts writes consent_confirmed_value_a and revision on friendships itself. Neither disappears with the children.

### F-T-052-375 at line 300

On 6296d1a4 report a profile with bio and preserve the report. Erase profile and back up on day 61. reports.bio is still in that backup. Q41 names only the message and Q42 gives absolute dates.

### F-T-052-426 at line 109

check.mts used the real readReport. Reader A was a friend of D. S reported D. Before removing friendship children and friendship, unconfirmed read returned you_know_them. Afterwards it returned shown.

### F-T-052-427 at line 200

check.mts began registration, inserted, took a second connection snapshot, committed. Present in snapshot = false, created after snapshot = false. Close this id later. Step 3 refuses the valid journal on that snapshot.

### F-T-052-428 at line 213

orders.mts copied one synthetic session, signed out, then restored just the saved row. lookupSession returned absent then present. No closure to replay, no invitation needed, and consent reset leaves sessions alone.

### F-T-052-429 at line 206

Back up active D, confirm deletion, wait a week, lose journal copies. Run --without-journal on that backup. The new journal contains no D, the old account is active and the command permits service.

### F-T-052-430 at line 213

Take a backup just before ordinary retention ends. Staff preserve after backup. Restore after the old retain_until. Replay no closures. The restored preserved flag is false, so safety/routes.ts deleteExpiredReports deletes the report on the next pass.

### F-T-052-431 at line 159

Paper schedule only. Writer A reads tail n, queues append n+1 and loses the database lock while file I/O is stalled. B takes the row, reads n, appends and flushes n+1. A completes the stale append. The next start rejects the duplicate. Two separate matching folders also diverge despite one row lock.

### F-T-052-432 at line 230

check.mts ran ANALYZE account_erasures with synthetic values, nulled both receipt fields and found the synthetic marker in pg_stats.histogram_bounds.

### F-T-052-433 at line 137

Hold the pair key for a closed friendship and compare legacy PUT before and after removal. The current party-only read queues before checking whether the pair is active.

### F-T-052-434 at line 104

Pause maintenance past hour 48 with an accepted request. Retry the same and changed choices. talk/facts.ts looks up by key without age. A read-only age filter still leaves migration 026 uniqueness blocking a fresh insert.

### F-T-052-435 at line 267

Follow the proposed order with A5 absent on day one or A9 running offline before B7. The first misses the explicit checklist and the second can destroy friendship evidence before the staff fix.

### F-T-052-436 at line 164

K3c1 closeForPerson commits and the disk write fails. Retry returns already via the early closed branch without another closeAccount. Check this branch, both receipt paths in auth/delete-account.ts and any retry after a failed flush.

### F-T-052-437 at line 203

Save backup day 26. Erase day 28. Restore day 29 with ERASING off. No missing closing and nothing overdue. Command succeeds and day 30 passes with messages still present. A long outage before A9 also invalidates the assumption at line 279.
