# T-023 slice 2 delta evidence

Reviewed cdf81b2..bbcf357894e5ea86c5502d62937a2e523f318f6a under D-071. HEAD and the local PR tracking ref agreed. Fix briefs read from origin/main. Commit d56710c added four reproduction files before fb849bb. Commit 6a73a98 added the second-pass reproduction before bbcf357. Byte comparisons of all five against the supplied originals were identical. No existing test file changed. The harness returns the captured original scope for post-close inspection. The owner is independently checked for null. No dependency edits. git diff --check passed.

## Independent verification

In an archive of the committed projects/yaarian at HEAD, from that directory, npm ci --ignore-scripts, npm run typecheck, npm run lint and YAARIAN_DB_TESTS=1 npm run test:m1 all exited 0. Initial sandbox DNS and loopback restrictions required a retry with access. The sandbox run also failed child-process config checks, which passed on the unrestricted rerun. No stack restart. npm reported 23 moderate vulnerabilities in the locked tree. No dependency changes were made.

    Shared     214 passed
    Backend    111 passed, 5 files
    Mobile     294 passed, 10 todo, 38 suites

## Matrix

Archive each revision separately. Use the same locked dependencies and built shared package. Overlay only the six added mobile test files from bbcf357, retaining each revision's own harness and source. Copy the adjacent storage reproduction to apps/mobile/__tests__/deltaStorage.test.ts. From apps/mobile run ../../node_modules/.bin/jest --runInBand --runTestsByPath __tests__/s2*.test.ts __tests__/deltaStorage.test.ts. Mobile storage, requests and the component hook environment are simulated.

| Test | cdf81b2 | 5579246 | bbcf357 |
|---|---|---|---|
| 301, 302, original 303, 304, both 305 and 306 variants, 309 | fail | pass | pass |
| 307, 308 | pass | pass | pass |
| 401 rejection then successful replacement and restart | pass | fail | pass |
| 401 explicit pin before replacement | fail | fail | pass |
| 601 failed replacement then sign-out | pass | fail | fail |
| 303 two transient failures | fail | fail | fail |
| unreadable cleanup at save reports failure | fail | fail | pass |
| Total passed / failed | 13 / 12 | 20 / 5 | 23 / 2 |

601 alone also passed at cdf81b2. At both fix heads the before-replacement restart is signedOut and the restart after the second durable cleanup is signedIn (expected signedOut). The only session on disk belongs to the rejected identity. The second registration was in memory with failed status and a visible notice. In a scratch copy only, extending the empty-owner condition at sessionStore.ts line 244 with (owns && stored === undefined && old?.sessionKey && old.owners.length === 0) made 601 pass. Across 14 targeted suites 104 tests passed, 10 todo and only the two-read quiet-window probe failed. That probe found the old quiet key still present after the cleanup record disappeared and startup succeeded. This experiment is limited to those traces.

## Independent mutations of bbcf357 in scratch

- Omit synchronous scope close in onUnauthorized. Guard 307 observes two PUTs instead of one.
- Change the drain duration to 50000, omit unsubscribe, or omit registration's opened hook, separately. Each corresponding 308 guard fails.
- Accept events during finish. The added residual 205 test fails waiting for an unexpected pending write.
- Replace this.views - 1 with this.views in dispose. All 95 active tests across the six added suites and sessionScope, consentSync*, clientSync* pass. Copy the adjacent detach reproduction into the test directory and run it alone. It passes on HEAD and fails on the mutant with two GETs instead of one.
- Return instead of throwing for UNREADABLE in pinOwnerlessRecord. All 101 active tests across the six added suites and session*, auth*, clientSync* pass. The adjacent storage test filtered with -t 'unreadable cleanup at save' sees saved and null instead of failed and a warning. The same probe passes unmodified at HEAD.
