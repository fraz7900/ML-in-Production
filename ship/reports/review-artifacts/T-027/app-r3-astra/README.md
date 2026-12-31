# T-027 reviewer A, narrow pass

See result.json for both verdicts. The scratch copies first and second contain the mobile source at ca78fb806 and 1ca328f4e. beforefirst contains the relevant b29fe31a9 source. merge and beforeboth contain the relevant 1fd77a7c3 and 53306a527 source. Only the source changed between comparisons. Run the following commands separately from the worktree root to prepare again. The copies use existing dependencies. No install.

    python3 data/unfriend-app-review3/prepare.py
    python3 data/unfriend-app-review3/compare.py
    python3 data/unfriend-app-review3/build.py

The original round-two evidence is copied unchanged. build.py makes delta.test.ts from the round-two Opus harness and checks.ts. It also makes later.test.ts from extra.test.ts, changing only the final pending fixture in the replacement control. The original gives that pending request Dec 2, before the second friendship started Dec 3. A pending request created Dec 4 passes both unchanged assertions. A pending request cannot ordinarily survive an intervening friendship between the same two people. See friends.ts, checkCreate and the transaction accepting a pending request. No database was used.

## Reproduction

From first/apps/mobile and beforefirst/apps/mobile under this scratch directory run

    flock -w 7000 /tmp/yaarian-tests-b.lock npm test -- --runInBand --runTestsByPath __tests__/delta.test.ts -t 'same scope|cached list|revisit'

All four pass before the delta. All four fail on #288. The two cached-list variants are F-T-027-441. The Friends tab showed “calm_fox is not your friend any more.” both after a failed refresh and beside the actual calm_fox button after a delayed refresh returned the same ID. The failure is a DELETE 503 after accepting a question and landing straight in its chat. While no new list was available, Back and Friends exposed the list held before acceptance. Point 5 and the explicit newer-list requirement of fix2 382 apply. The other failures cover the first fresh list after remount (442) and a revisit with the requests read offline (443).

From second/apps/mobile run

    flock -w 7000 /tmp/yaarian-tests-b.lock npm test -- --runInBand --runTestsByPath __tests__/delta.test.ts __tests__/later.test.ts __tests__/zzProbe2O.test.ts __tests__/session.test.ts __tests__/unfriend.test.ts __tests__/unfriendAskAgain.test.ts __tests__/f5App.test.ts __tests__/f5bApp.test.ts __tests__/f5cApp.test.ts __tests__/f9ProfileLines.test.ts

173 passed, 5 red in delta only. Same four plus F-T-027-444. Run just delta.test.ts with -t 'conflict during' at merge and beforeboth to isolate the integration change. The older head shows a duplicate offer. The merge and final head suppress it but wrongly describe the refused request as sent. The 409 is deliberately followed by failed requests reads. Actual successful send, out-of-order requests reads, a separate fresh sign-in scope with the same test account, send and retry after recovery, a full list, an old list with delayed history and message, timeout with no list answer, replacement and newest-ID reload counts passed.

The original extra.test.ts in place of later.test.ts, without delta, gave 163 passed and the one inconsistent fixture failure. The numbered repros passed. From second/apps/mobile also run

    flock -w 7000 /tmp/yaarian-tests-b.lock npm test -- --runInBand --runTestsByPath __tests__/zzProbeO.test.ts -t '409 beside|a late 204 does not forget'

383 passes. Deferred 384 still fails the last assertion, as expected.

From first/apps/mobile run

    flock -w 7000 /tmp/yaarian-tests-b.lock npm test -- --runInBand --runTestsByPath __tests__/extra.test.ts __tests__/session.test.ts __tests__/zzProbe2O.test.ts __tests__/chatReview.test.ts __tests__/zzProbeO.test.ts __tests__/unfriend.test.ts __tests__/openChatGone.test.ts -t '404|two concurrent|earlier late|remount in same|P[34678] |a late 204 does not forget|368|382|383|closes the chat, drops'

29 selected passed. Separately 70 passed in unfriend, openChatGone and the applicable green delta controls.

## Faults

From the worktree root run

    flock -w 7000 /tmp/yaarian-tests-b.lock python3 data/unfriend-app-review3/mutations.py

Each edit is restored in finally. The original success fixture uses an unallocated 1. The allocated fixture reserves 1 using nextAskedReadSeq before removal. Both catch a fixed cutoff of 1, only the allocated fixture also passes on unmutated code. The zero fixture catches skipping forgetFriend, misses the fixed cutoff. Suppressing sends for every removal entry survives 368. Ignoring keptOver and never taking it back each fail two tests. Skipping notice conversion fails 382. Unconditional forgetAsked fails 383. Tracking only the first acceptance fails 381/391. Skipping the reload using the current session items fails 392. A guard using the stale listed closure still reloads here. Doubling reads only for listed friends passes the file. Replaying an empty list fails incoming and accepted 393. Outgoing stays protected through session memory. The no-newer control expects an offer.

No full suite, lint, typecheck, CI, database, device, native services or real network. Independent in-memory mobile tests only.
