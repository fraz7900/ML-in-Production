# T-015 Phase 2 Astra review, 2026-12-20

Verified GitHub head OIDs and base branches, local ancestry and the published decision ref. Compared each head to the listed base. All diffs are under apps/mobile. No manifest dependency or shared interface changes, removed tests or weakened assertions found. The old single timer count now includes the poll and still requires zero after teardown. The teardown double gained the new media interface.

| PR | Base | Head | Verdict | Added + removed | Independent mutation | Baseline passed | Mutant failures |
| --- | --- | --- | --- | ---: | --- | ---: | ---: |
| #88 | 04f2bd4 | ce89bb8 | FAIL | 876 | Replace oweFresh with trigger, callControllerReconcile | 44 | 5 |
| #92 | ce89bb8 | c60d670 | FAIL | 1238 | Ignore the longer Retry-After, tokenProvider | 43 | 3 |
| #96 | c60d670 | dd80ee6 | PASS | 740 | Disable fetch refusal, liveKitSdkContainment | 7 | 3 |
| #97 | dd80ee6 | f2201aa | FAIL | 574 | Remove stop owner check, audioQueue | 25 | 3 |
| #99 | f2201aa | d354b96 | FAIL | 1348 | Skip stopLate on mute settlement, liveKitMediaLate and p2-opus-repro-601 | 4 | 2 |
| #101 | d354b96 | 27b670e | PASS | 550 | Skip runtime controller destruction, callRuntime and callRuntimeFence | 14 | 6 |
| #102 | 27b670e | 665a179 | FAIL | 1116 | Refresh on closed instead of open, callRefreshWiring | 11 | 4 |
| #100 | b78929d | 616f77f | PASS | 205 | Drop device-only options, deviceOnlyStorage | 11 | 3 |

The review protocol counts tests. Five diffs exceed the roughly 600-line split threshold, including #88, #92, #96, #99 and #102. Only #100 meets the 400-line target. This is a process issue. Each mutation ran in an isolated copy at its own head, with identical suites before and after the change. All eight failed by assertion.

## Clean checks

- Exact project archives under isolated review scratch, Node 24.21.0. At 665a179 npm ci --ignore-scripts, npm run typecheck, npm run lint and npm run test:m1 exited 0. Shared 214, backend 146 and mobile 885 passed in 72 mobile suites, with 10 mobile todos. The install reported 23 moderate advisories on the unchanged lock.
- At 616f77f npm ci --ignore-scripts --offline, shared build and npm test -w @yaarian/mobile -- --runInBand passed, 41 suites and 326 tests with 10 todos. Expo introspection showed allowBackup false in both config and generated Android manifest. The pinned iOS SecureStore update path applies explicit accessibility on duplicate keys. Legacy migration is best effort. A failed rewrite still permits restoration and retries on a later launch. No physical backup or audio measurements were performed.
- Sandbox restrictions interfered with registry access, backend fixtures and Expo introspection. Full project reruns with the required access produced the results above. A mobile-only archive also lacked relative test fixtures and was superseded by the full project run.
- The real pinned 2.26.3 SDK control observed the failed-upgrade validation request. Guarded cases blocked validation and region egress and kept the synthetic value out of inspected console sinks. No production room credential logging or persistence or runtime camera call was found. The shared schema and receipt check enforce the deployment policy and 60-second ceiling. The standalone guard limitations are 713 and 715.
- The existing tests cover the owed read across ambiguous accept, consumed versus abandoned intent, proof and one-end guards, retry delays and terminal errors, late mute settlement, session close, neutral text, socket open and foreground hooks. The unavailable native stack and both rollout switches fail closed. The 401 transport test exercises separate sessions while accepting. It does not itself drive a delayed same-session 401 through active media. Existing follow-ups 604, 606 and 607 still matter for process-wide audio ownership, overlay coverage and active controls. A profile wait can occur with start and accept disabled.

## Reproduction

Copy the corresponding p2-astra-N.test.ts into apps/mobile/__tests__ in an isolated copy of the listed PR head after the locked install and shared build. From the mobile workspace run npm test -- --runInBand p2-astra-N. Filter by the numeric ID with -t if desired. All 18 assertions failed as described at their respective heads and together at 665a179. The added tests typechecked at 665a179. Line numbers in the JSON refer to each introducing head. Only synthetic credentials, fakes and intercepted transports were used. The two #96 cases exercise hardening outside the pinned SDK flow.
