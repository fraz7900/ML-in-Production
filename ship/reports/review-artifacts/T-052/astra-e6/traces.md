# E6 review at ea314bd8

## Reproduce

From projects/yaarian/services/backend with local test Postgres and Redis, run

    NODE_ENV=test YAARIAN_TEST_DATABASE=yaarian_astra_e6_test timeout 35s ../../node_modules/.bin/tsx ../../../../data/e6/extra.mts

This imports check.mts. Each uses an isolated schema and a test Redis prefix. The first schema uses synthetic histories to exercise individual projections, real pair locks and real intake processing after a simulated inbox insert. The second isolates the single outgoing request with real registration, request and deletion routes. Only the proposed SQL effects are simulated. No E6, K3c, H5 or LiveKit service ran. The first exploratory run passed a body to the token endpoint and got 400 twice. The saved run corrected it to no body.

    NODE_ENV=test YAARIAN_TEST_DATABASE=yaarian_astra_e6_test timeout 15s ../../node_modules/.bin/tsx ../../../../data/e6/drop.mts

Used after both runs. Absence confirmed. From the worktree root, timeout 5s node data/e6/paper.mjs runs illustrative examples of the text's start conditions. This is a small model of failures, not a restore test.

## Observations from extra.mts

    28 tables, 200 columns (excluding the view)
    request action, end, token, talk retry, register, sign-in 409 200 403 200 409 200
    consent_ops after one writer 0 (seeded 501)
    overlap friendship read TypeError
    late join ignored, state done
    request action, end, token, talk retry, register, sign-in 404 404 404 409 201 401
    restore of barred snapshot with list but skipping barred, lift done, active, 200
    day 3 non-accepted 0
    only one outgoing, before, after, old session 409 201 401
    late block before release true 404
    late block if removed on release false 201
    retained evidence preserved true, copied true
    expired invitation stored 1

## Additional design schedules and expected checks

357. Close D with no successor. Keep L's block and an indefinite practice restriction. Issue K3c after D one day before name release. Apply lines 54 and 84 literally. Claim on the next day after release. carryOver has neither protection to copy. Reverse claim and release and require identical protection. Also try a retained name on another predecessor and both sides closed with valid grants. An expired or revoked grant alone should protect nothing.

364. Take snapshot at list record 1. Append 2 for D and 3 for B. Move database to a host with only 1, with 1 and 3, with a cut inside 2, with an empty folder or with an unrelated longer list. Refuse every start. Two writers read the same tail and append different records numbered 2. Never silently pick one. Stop between flush and database acknowledgement, then replay twice without reassigning a number or accepting divergent duplicates. Compare to external committed state even on normal restart.

367. Back up day 5. Erase day 28. Restore day 32, raise era, finish era reset but interrupt before replay. Start twice with an unreadable list, then a valid list and the ordinary switch off. Keep staff, webhook (app.ts 346–355), API and maintenance out until independent recovery completion. Never run an old binary. A second process on a different host must not accept a different list. Verify sign-ins, preserved reports, consumed linked codes, restrictions and blocks against committed recovery data. An ID born after the snapshot may legitimately be absent. Do not close a different ID by name or line.

369. Seed one ended practice call with L attendance and a report. Remove the call but leave the report's call_refs row. Migration 026 points attendance to that row, not calls. Compare the remaining attendance against the known pre-delete call ID. Later expire the report and assert eventual removal of the unreferenced anchor. Also simulate losing the mapping for one queued file before confirming deletion.

370. Retain a single cleanup row past the deadline. Check profile, terms, requests unrelated to that call and messages are already empty, erased_at still null and the alarm present. Settle late, resume twice. No cleanup, calls or residual friendship stamps remain. Test the delayed case with a practice binding too.

372. Let an unused grant expire. An expired claim is rolled back. Verify eventual removal even with no claim and no erasure due.

373. Seed preserved and ordinary reports about D, change the preserved copy to another nonempty text, retain every ID. A count and a comparison of living-living pairs alone pass. Require rejection. Repeat with a shortened restriction on D, a lost original tombstone date, a release before its deadline, a hidden held request made visible and an intermediate over-delete followed by repair. Check all rows after each commit and validate projected API replies. Cover 199/200/201 equal-time requests, cursor boundaries, no pushes and concurrent actions on both sides of the exact cutoff.

374. Launch a and b alone. Delete on day zero. Read the receipt columns at hour 25. No writer in this installation empties them. Require both null even with ERASING off. Test a retry just before expiry as well.

375. Preserve a report and run the ordinary sweep after 366 days. Migration 003 and safety/routes.ts keep it. An account banned indefinitely may also retain its name indefinitely. A backup made just before day 30 with a 14-day lifetime can contain content until nearly day 44.
