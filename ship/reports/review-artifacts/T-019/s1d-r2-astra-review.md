# T-019 slice 1d round 2

#103 d36a62b FAIL on F-T-019-1201. #104 b252ab4 FAIL on F-T-019-1221. The latter also inherits the late decision from #103.

Apply s1d-r2-astra-103.patch or s1d-r2-astra-104.patch to the corresponding head in a disposable copy with patch -p1. From projects/yaarian after npm ci --ignore-scripts and npm run build:shared, use the corresponding command.

    YAARIAN_DB_TESTS=1 npm run test -w @yaarian/backend -- src/join-check.test.ts -t 'no late completion'
    YAARIAN_DB_TESTS=1 npm run test -w @yaarian/backend -- src/join-removal.test.ts -t 'timeout with an uncertain|F-T-019-1221'

- 1201 (§§1–2). Both runs on #103 rejected at the caller but read done/check after the two locks cleared. The last timeout refresh precedes the call lock. Subsequent statements reuse that timeout and the race does not cancel the transaction. On #104 both runs returned 503 with done/check instead of pending/remove after the listing failed. The fallback cannot update a completed item. Ensure a transaction past its deadline rolls back before publishing a decision.
- 1221 (§1). Both runs on #104 observed [waiting, 1] after 5500 ms. The 2000 ms intake statement timed out, then the fallback upsert waited on the same uncommitted insert without a statement bound. The observation time is a diagnostic threshold. The defect is the missing bound. Run only the 1221 test before the maintenance test on 02d6c97 and 72b2c33 for controls. Both returned [503, 0]. Bound the fallback persistence statements too.

Both heads passed npm ci --ignore-scripts, typecheck, lint and YAARIAN_DB_TESTS=1 npm run test:m1. Shared 229, backend 223 / 245, mobile 319 with 10 todo. Both original patches match the committed additions verbatim. 96d75cd failed 1201 and 1202, 92d6a33 failed 1203 through 1208. All original tests passed at the reviewed heads. No existing tests weakened or removed in the deltas.

Additional checks passed for a blocked initial generation read, all four control entry points in the three non-test environments, target-first ambiguous listing and denial with all direct pool queries rejected. In separate copies with the committed tests, disabling generation retry and nonce comparison on #103 caused three failures. Dropping both removal SID guards on #104 caused four failures. For 1209 append the following to migration 015 on #103 and run the join-check suite. Only the new pre-existing-row comparison fails.

    UPDATE livekit_inbox SET attempts=0, event_created_at=1;

Round 2 cap reached. Escalate both remaining MAJORs together under review protocol §4.
