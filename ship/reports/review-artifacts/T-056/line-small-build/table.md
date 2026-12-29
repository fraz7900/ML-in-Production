# T-056 line-small: tests for the gaps the last reviews left, 2026-12-29

Builder: Sonnet 5.6. From `2b7b8619e2a358cff134fc9e16e7ee282a9f9318` to **`eb122b0137e88699c2e2b33c3790f67e40c90f44`** on `agent/T-056-line-small` (pushed). One commit: 3 files, 17 added and 8 removed lines. No product code.

## Points and fault proofs
Faults are planted by `fault.config.mjs` (copy beside this file), which changes the source while it loads.

| Point | Change | Fault (`FAULT=`) | Red test and words of the failure |
|---|---|---|---|
| 820 | the one-second test starts at a clock of 60 s | `820` timer runs to the end itself | "lets nobody wait longer than a second, or than its own deadline": `expected [] to deeply equal [ [ 300, 'short internal' ] ]` (1 failed, 29 passed) |
| 821 / 825, the second | released at exactly 1,100 | `821-exact` `>` for `>=` | "refuses a waiter whose time is over when a place comes free...": `expected [ 200, 200, [ 'late', 'fresh' ] ] to deeply equal [ …(3) ]` |
| 821 / 825, own end | released at exactly 400, with a live waiter behind | `821-exact` | "refuses at the handover by the request's own deadline...": `expected [ { status: 'active' }, …(2) ] to deeply equal [ 503, [ 'next' ], [ +0, +0, +0 ] ]` (2 failed, 28 passed) |
| 821, count | a ninth front waiter; the back comes before it | `821-count` count starts again after an overdue waiter | "ends a waiter at its request's own deadline...": `expected [ 503, …(1) ] to deeply equal [ 503, …(1) ]` (1 failed, 29 passed) |
| 850 | one more row in the second look's test: 409 `suspended`, stays in front | `850` without `error.status === 403` | "forgets a key that the second look refuses...": `409: expected 2 to be 1` (1 failed, 29 passed) |
| 855 | the line is `[1,0,8]` before chat is sent and `[1,0,9]` before letting go | `855-beside` refuses the one behind eight waiters | "keeps 300 strangers off the connections of chat": `expected [ 1, +0, 8 ] to deeply equal [ 1, +0, 9 ]` |
| 855 | the same, the last upload 1.3 s late | `855-beside+855-late` | `expected [ 1, +0, +0 ] to deeply equal [ 1, +0, 8 ]` |
| 855, the test as it was | the two looks taken out | `855-beside+855-late+old-855` | green (1 passed): the gap the review found |
| 851 | README line 27: "or a wait in the line lasted one second" | none (text) | |
| 835 | the comment: "a caller who came only after the shared one had failed would ask a third" | none (text) | |

850: as far as I looked, no real route answers a signed-in request with a thrown 409 whose word is `suspended` (the call routes answer 404 or 401 first, or say `not_accepted`). The row throws it through the existing `/test/lapsed` hook.

The red runs of the 300-strangers test also print unhandled "cut without an answer" errors (1, 9 or 2): uploads still open when the failed test is torn down.

## Limit of 855
`855-late` alone, with no product fault, is also red (`[1,0,0]` for `[1,0,8]`): an upload more than a second late lets the waiters run out before the look. The wait for the 291 answers stays (orchestrator). The room is this, from the first upload to the 291st answer, against the waiters' 1,000 ms:

Command (20 runs; the 10 runs had `taskset -c 0,1` before vitest and `--repeats 9`):

```
FAULT=measure YAARIAN_TEST_DATABASE=yaarian_t056ls_test DATABASE_URL=<5433> flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --config <scratch>/fault.config.mjs --maxWorkers 2 src/files/receive.test.ts src/auth/sign-in-line.test.ts -t 'the sign-in line|300 strangers' --repeats 19
```

`measure` is no fault: it only prints the time. The whole of `sign-in-line.test.ts` ran beside it.

- 20 times, 16 processors: `Test Files 2 passed (2)`, `Tests 31 passed | 69 skipped (100)`
  MARGIN ms: 220 154 103 102 102 101 102 102 103 103 102 103 105 103 102 105 156 113 102 153
- 10 times, `taskset -c 0,1`: `Test Files 2 passed (2)`, `Tests 31 passed | 69 skipped (100)`
  MARGIN ms: 232 158 104 103 106 104 102 102 103 105

## A cache that hid the faults
The first four fault runs were green: vitest reused a file transformed in an earlier run without a fault. With `fsModuleCache: false` in the scratch config every fault above applied (each run prints `FAULTED <file>`). Only runs made with that setting are in the table. A fault config without it can report a fault as unseen when it was never planted.

## Checks on the committed tree
- `npm run typecheck` (builds shared first) and `npm run lint`: no error reported.
- `src/files src/auth src/admission.test.ts`, one run: 30 files, 680 tests passed.
- Full suite: not run (orchestrator).

## Refused command
dcg `950405` (`redirect-truncate-root-home`): a log redirect into a folder that the same command made. Not split, code not used; log files dropped from the job (orchestrator). No deletion, nothing installed, no PR, no push to `main`.
