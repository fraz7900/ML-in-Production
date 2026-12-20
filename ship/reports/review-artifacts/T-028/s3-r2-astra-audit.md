# T-028 slice 3 round 2 delta

PR heads matched be5b8da, 246bee4 and b2d3638. Reviewed the transport diff and both range-diffs against the specified heads. The restack changed only context in the earlier implementation patches. No unlisted assertion on main changed in this pass.

## D-111 audit against origin/main and the approved addendum at 1b0358e

- #95 confirmQueue.test.ts was added in this slice. Both total counts rise by one for the held GET under 1801. Foreign counts remain 1 and 0.
- #94 consentV2Wiring.test.ts was added here. Under 1810 the first open now counts, with no extra refresh on connecting, close or duplicate open. Reconnect still adds one.
- #94 consentReceipts.test.ts was added here. Under 1808 the extra GET started ahead of failure accounting disappears. The conflict test pins five GETs and five POSTs including initial load and still requires exactly one 1 s timer. Section 10 reflects the three-repeat limit.
- #94 delayed OFF in consentReceipts.test.ts and trace 2b in clientSync.acceptance.test.ts exercise 1812. The latter file exists on main but trace 2b is new and explicitly required under D-111 trace 2. Both schedules still check OFF after late ON. They now confirm a distinct recovery OFF at revision 3 and check the pre-late state. The original scripts select the stalled ON after the queued OFF is discarded. Their two failures at revision 2 are correct for those obsolete schedules. The adapted scripts retain both revision-3 assertions. No weakening found.

## Reproduction

In disposable mobile copies with locked dependencies and shared built, put the corresponding saved files under __tests__ and run the locked Jest binary with --runInBand --no-cache --runTestsByPath followed by each relative test path.

- The four original files matched the first test commits byte for byte. Failures at 5710ca0, e95908d and b4f40e0 were 1, 3 and 10 respectively. The 1801 integration case already passed at b4f40e0. Cumulative committed probes passed 1/1, 4/4 and 15/15 at the respective updated heads. Original unadapted files at b2d3638 passed 13/15 as explained above.
- F-T-028-1821 uses s3-r2-astra-94.test.ts. Passes at 682c50f, fails at b2d3638. Keep newer pending intent distinct from the earlier reply that settles.
- F-T-028-1822 uses s3-r2-astra-95.test.ts. Passes at e95908d, fails at 246bee4 and b2d3638. Integration witness s3-r2-astra-ui.test.ts at b2d3638 captures both success and failure. Publish the resolved state or recovery obligation before clearing checking.
- At b2d3638 npm ci --ignore-scripts, typecheck, lint and YAARIAN_DB_TESTS=1 npm run test:m1 passed with network access for install and local services for tests. Shared 266, backend 177, mobile 432 passed and 10 todo.

## Round limit

1. How should the two remaining MAJOR regressions be handled? Recommend one narrowly scoped pass for 1821 and 1822 with the saved tests first. Other options are to accept a documented limitation, split the PRs or stop.
