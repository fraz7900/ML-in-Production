# T-019 slice 1d Astra review

Reproductions use isolated database schemas and the existing test media fakes. Apply s1d-astra-103.patch to 8877df5 or s1d-astra-104.patch to 02d6c97 in a disposable review copy. From projects/yaarian after npm ci --ignore-scripts and npm run build:shared, run the relevant command.

    YAARIAN_DB_TESTS=1 npm run test -w @yaarian/backend -- src/join-check.test.ts -t F-T-019-12
    YAARIAN_DB_TESTS=1 npm run test -w @yaarian/backend -- src/join-removal.test.ts -t F-T-019-12

Every added assertion failed on the corresponding head. The tests ran in scratch copies of the suites.

| ID suffix | Observed |
|---|---|
|1201|Allowed after two waits totaling about 900 ms with 650 ms budget.|
|1202|Initial inbox read still waiting at 2800 ms with 250 ms budget.|
|1203|Two entries with identical identity, target second. Work marked done.|
|1204|Two alerts for a single item after two retries wait for the same locked row.|
|1205|First insert fails once, participant listing fails, no retry row despite DB recovery.|
|1206|A validated production configuration invokes the injected drop callback. No environment switch or bound listener exists.|
|1207|Retry loses DB during probe and leaves the blocked participant present despite functioning removal RPCs.|
|1208|A failed post-commit target read leaves the denied participant present. The durable item survives.|

Both original heads passed typecheck, lint and test:m1 (229 shared, 220/236 backend, 319 mobile with 10 todo). Required CI checks green. All mutations were confined to separate scratch copies and each run used the original tests.

- 8877df5 disabling sameGeneration retry and omitting room.metadata === retained.nonce together caused three failures in join-check.test.ts.
- 02d6c97 removing both SID mismatch guards in removeParticipant caused four failures across join-check.test.ts and join-removal.test.ts.
- 1209 on 8877df5 append UPDATE livekit_inbox SET attempts=0, event_created_at=1; to migration 015 in a disposable scratch copy. All 36 join-check tests still passed. The migration test creates its only event after migration. The original migration itself passed an independent upgrade from a pending and a completed 014 row comparing all original fields.
- Additional interleavings at the probe passed on 02d6c97. A concurrent end using finishCall with failed cleanup resulted in denial and retained cleanup. A ringing-to-accepted transition with reserveProvisioning and settleRoomProvisioning invalidated the first probe and allowed only on a matching fresh probe.
- 103 changed 481 lines and 104 changed 570, above the approximate 400 target and below the 600 split threshold. Both touch rooms as their sole critical area. Tests landed first at a836cbb and 8583a2c. In 2155d45 the lock fixture was corrected and the duplicate case changed from denied to allowed, so duplicate denial was no longer exercised there. The three changed done expectations on 104 follow section 4.2 step 1. The recent identical synthetic SID limitation is acceptable for 1d provided 1f makes a fresh decision every sweep.
