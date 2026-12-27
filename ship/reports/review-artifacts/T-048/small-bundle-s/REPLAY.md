# T-048 and T-051, Astra S, round 1

Head `26d5bd38b36b27bdf8a36335ef9c425fed4c85c5`, base `5a1fabf75b5d845ea9a1a1b6960d7d2ac83edb24`.

FAIL. All five original reproductions are fixed. Two MAJOR regressions remain, a healthy timeout test failing after a pause and duplicate report submission through a retained callback during drain. Two other synchronous close cases predate this change. Focused runs only. See REPLAY.md.

Run from the reviewer worktree root with this directory at `data/smallb-s/`, existing Node 24 workspace dependencies, local PostgreSQL and Redis, and the assigned database name free. The scripts adapt the prior Astra f10 and dress-fix5 drivers. They use one worker each and transform code in memory. Review the named logs for each case. The drivers intentionally continue after expected test failures.

## Mobile

`node data/smallb-s/app.cjs` uses Jest in band with --no-cache. The new four tests all passed at head and all failed with the base outbox. Nine related suites passed 224/224 on each. The 24 additional S cases had 21 passes on head and 18 on base. See probe-head.log and probe-base.log. The old reentrant case now answers a second request only if one was made and also requires exactly one total fetch.

`node data/smallb-s/app.cjs probe-head probe-base probe-reset guardClosed` reproduces 861–863. For 861 the drain retry log shows the flag before the second tap, the fetch count and whether two request bodies matched. Head printed false 2 true, base and disabling just the reset printed true 1 false. Refusing new report reservations after close printed false 1 false. The gate in the fixture only prolongs the draining phase. The normal signingOut screen change occurs before drain, so a retained callback is essential to this demonstration.

For 850/855, reportOnly and blockOnly each missed the opposite kind and failed one test. For 851, noGuard failed both notice tests, noGate failed Block, and noReset failed report. The true flag was still visible synchronously before finally ran. For open behavior twice and loseOlder each failed the mixed hold/retry case as intended. See loaded and fault_ran markers. No cross-account disclosure was observed.

## Server

`node data/smallb-s/server.cjs` uses Vitest --no-fsModuleCache and drops yaarian_smallbs_test in finally. Only the two stuck-answer cases are selected, often only the no-answer row. TEST identifies the original file and SHA-256. LOADED and PROBE lines show execution. No assertion changed. Old versions are loaded with git show.

`node data/smallb-s/server.cjs afterArm gapEarly gapClean` covers 860 and the original issue. afterArm pauses immediately after socket.setTimeout returns in the server listener, leaving the correct timer running. gapEarly and gapClean pause during connection before the request. The server-side test file on 2ab2f00a matches the base.

| Case | faa74ed4 | b07e5ae7 | 3087b4e9 | 2ab2f00a | Head |
|---|---|---|---|---|---|
| Correct timer, 600 ms pause after arming | pass | fail | pass | pass | fail |
| 2200 ms, 600 ms pause before upgrade | pass | fail | pass | pass | fail |
| 370 ms, both rows | fail both | fail both | fail both | fail both | fail both |
| 2390 ms, no answer | fail | fail | fail | fail | fail |

Head also passed both unmodified timings, gapClean, before acceptance and stalls starting 0, 200 and 450 ms into the pause. The 2200 ms fault failed alone and with the 200 ms offset. A disabled timer failed the bounded release check. A TCP connection held 3 s then closed without a request failed explicitly with “Server did not see the upgrade request”.

The full mobile suite, whole upgrade file, typecheck, lint, CI and real devices were outside this review. No tracked edits. Scratch retained for copying.
