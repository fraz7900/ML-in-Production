# PR 85 round 2 delta review

Reviewed a0a2a7d..f7adca0d338f06d7b5455a40fcebeba3ca1ee34f. Five mobile files changed. No dependency or lockfile change. git diff --check passed.

## Tests first

24b8f5c is the direct child of a0a2a7d and changes only tests. Its callApiAstraRepro.test.ts is byte-identical to p2a-astra-repro.test.ts, including the positive control for 402. The only test change in f7adca0 after 24b8f5c is an appended mixed-case and duplicate-extra test. The original 32ba781 callApi.test.ts lines 178–184 match head byte for byte. The weaker null check from a0a2a7d is gone. Header expectations now use wire literals. Both 3600 and 3601 cases remain and roomTokenPolicy.test.ts is unchanged. No test removed or weakened.

In isolated mobile archives with the same installed dependencies, run Jest --runInBand --runTestsByPath __tests__/callApi.test.ts __tests__/roomTokenPolicy.test.ts __tests__/callApiAstraRepro.test.ts.

- 24b8f5c had 75 passes and 14 failures. All ten marked non-accepted combinations failed for 401. The lowercase collision and invalid ID each failed once for 403 and 404. The original assertion and its copy failed for 405. The correct literal negotiation and proof passed at baseline as expected for 402.
- f7adca0 had 90 passes before and after mutations.

## Isolated mutations

Apply one edit at a time to f7adca0 and run the three suites above. All 90 tests ran each time. Numbers are failing assertions by test case. File lines refer to src/calls/callApi.ts unless stated.

| Edit | Failures |
| --- | --- |
| Drop headers on 122, 126, 133, 145 separately | 2 create, 2 GET, 5 actions, 2 token |
| Remove signal spread in src/api/client.ts 125 | 1 |
| Disable boolean guard on 32 | 3 |
| Default missing proof on 35 to true | 6 |
| Raise cap on 15 to 9999 | 1 |
| In roomTokenPolicy.ts 23 allow 61000 ms | 2 |
| There allow zero lifetime | 2 |
| On 17 force allowLocalDev true | 4 |
| On 17 remove null environment guard | 3 |
| Set version on 11 to 1 | 8 |
| Rename header on 10 to Other-View | 8 |
| On 132 transform action response to clear acceptedByThisSession | 1 (402) |
| In src/api/client.ts 67 use name without lowercasing | 1 (403) |
| On 68 check PINNED_HEADERS.has(name) while still folding extras | 1 (403) |
| On 37 accept marked calls regardless of state | 10 (401) |
| On 110 return network instead of invalid_input | 1 (404) |

No survivors in 19 runs. The filter-only mutation proves that rejecting case variants is tested independently of deduplicating extras.

## Additional controls and project checks

- All f7adca0 focused tests against a0a2a7d production code gave 75 passes and 15 failures. The extra failure was the mixed-case test appended in the fix commit.
- The two original 32ba781 suites against f7adca0 passed all 68 tests. An independent probe of fetchRoomToken("bad") with staging policy confirmed a RoomTokenError with kind invalid_input, status 0, null code, null retryAfterSeconds and zero fetches.
- From projects/yaarian, npm ci --ignore-scripts succeeded with registry access after sandbox DNS failure. npm reported 23 moderate advisories. No lockfile changes. npm run typecheck and npm run lint exited 0.
- The sandbox denied database and listener access and generatedConfig failed. With local service access, npm run test:m1 exited 0 with 214 shared, 146 backend and 405 mobile passes plus 10 mobile todos. Two CPUs, sequential workspace runs, focused Jest runs in band.
- PASS. All five IDs fixed. No new issues in the reviewed delta.
