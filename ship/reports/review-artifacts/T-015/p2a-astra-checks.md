# PR 85 review at a0a2a7d

Compared b78929d...a0a2a7d. All seven files are under the mobile app. 501 additions and six removals include 296 new test lines. One slice above the approximate 400-line target and below the 600-line split threshold. No dependency, critical path, existing test or lockfile changes against base.

From projects/yaarian, npm ci --ignore-scripts succeeded with registry access (23 moderate advisories reported), then npm run typecheck and npm run lint passed. The sandbox denied database and listener access and generated config failed there. With local service access, npm run test:m1 exited 0 with 214 shared, 146 backend and 385 mobile passes, 10 mobile todos. CPU affinity limited to two cores.

In isolated mobile archives with the same installed dependencies, ran Jest --runInBand --runTestsByPath __tests__/callApi.test.ts __tests__/roomTokenPolicy.test.ts. Both suites failed to load at 32ba781 because callApi was absent. All 70 tests passed at head. Using both original tests against head gave 67 passes and one failure at callApi.test.ts line 182 (F-T-015-405). The implementation commit also added 3600 and 3601 cases.

With a clean copy of head for each mutation, the following numbers of tests failed out of 70. The restored suite passed. Lines refer to src/calls/callApi.ts unless otherwise indicated.

| Change | Failures |
| --- | --- |
| Omit Call-View at lines 115, 119, 126, 137 separately | 1 create, 1 GET, 4 actions, 1 token |
| Omit signal at src/api/client.ts line 112 | 1 |
| Disable boolean check at 32 | 3 |
| Default missing proof to true at 34 | 1 |
| Raise Retry-After cap at 88 to 9999 | 1 |
| Set upper lifetime to 61000 ms in roomTokenPolicy.ts line 23 | 2 |
| Allow zero lifetime there | 2 |
| Force allowLocalDev true at roomTokenPolicy.ts line 17 | 4 |
| Ignore null environment there | 3 |
| Change version at 11 from "2" to "1" | 0 |
| Rename header at 10 to "Other-View" | 0 |
| At 125 use CallViewResponse.transform(view => ({ ...view, acceptedByThisSession: undefined })) for act only | 0 |

F-T-015-402 is a positive control in p2a-astra-repro.test.ts. It passed at head and failed under each of the last three mutations separately. The saved suite typechecked and produced 13 failures and six passes on clean head. F-T-015-401 accounts for ten failures, F-T-015-403 through 405 for one each.

The actual header is correct on all seven paths. Unmarked accepted replies carry no proof. Invalid marker types and extra keys fail. The adapter passes read and token signals, calls the 401 handler before body parsing, validates seconds hints and enforces expiry and the shared origin schema. No credential logging or URL interpolation found in this slice. For wiring, pass resolveAppEnvironment output including null, keep Accept disabled until D-112, and enforce D-113 before SDK entry even for locally valid loopback origins. Device-only storage belongs to 2f under D-114.
