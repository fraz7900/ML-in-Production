# T-051 dress fixes 2, Astra S

FAIL at `fcb7337f98e8c268fb970a8adc190ccf16e0f945` against `faa74ed440f68e16ea6e5947b8979b98abc948d1`. The build brief for 750 requires unchanged expectations and limits. The two base-to-head reversals below violate that requirement.

## Replay

From the detached head with this folder at `data/dressfix2-s`, Node 24.21.0, existing workspace dependencies and local PostgreSQL and Redis running, use `node data/dressfix2-s/run.cjs`. Use only when the assigned database name is free. The driver creates and drops only `yaarian_dressfix2s_test` by name, using the local maintenance connection for database administration. Each run uses one worker and `--no-fsModuleCache`. The driver records expected failures too. Compare the logs to this table.

`compare.mjs` substitutes the base test from Git in memory for base runs. Product sources are identical across the delta. TEST identifies the loaded test variant. ARM, CUT, DELAY and WRONG come from inside the modified server paths.

| Logs | Base | Head |
| --- | --- | --- |
| base-clean, head-clean | 3 pass | Same 3 pass plus the 408 case |
| base-reuse, head-reuse (751) | 2 failures at [true, 0] instead of [true, 1] | 2 pass |
| base-late, head-late (752) | Empty status at 300 ms, release succeeds | Passes despite a 650 ms server delay |
| head-wrong | Not run | Fails in the helper called at line 79, 409 instead of 403 |

For 751 the server arms a 180 ms timer on the second request on the same socket. Both base CUT messages say alreadyClosed=false. Both head messages say true because afterEach has already destroyed the client. For 752 only the refusal is delayed. A separate injected 409 confirms that the exact status still matters.

## Reading checks

- The per-app counter precedes listen. The 50 and 41 totals include refused upgrades and the actual WebSocket. Injection creates no TCP client. The other letGo cases each use one connection, even with multiple requests. A missing connection times out. The two new request-event waits have no local timeout but run under the suite's 60 s case timeout. No unbounded test found.
- The polling defaults are 50 ms and 1000 ms in Vitest's `createExpectPoll` (installed `index.D5jWOaqm.js`, lines 7366–7369 and 7461). Other 300 ms samples, including 100/417 and WeakMap deletion, now allow the default poll window. The 408 status gets a separate 4000 ms after release. The shutdown races still bound stopping, with the status checked separately afterward. No expected status was removed.
- README line 78 matches normal requests by the appropriate participant. The terminal path precedes the disabled switch. Expiry takes priority over other terminal outcomes. See the route references in t051.json. At lines 186–190 the administrator commands create a login and an owned database on a fresh default cluster. The server migrates before readiness (src/app.ts lines 300–308, 349–404). No README commands were executed.
- No full suite, load run, README tests, lock scan, typecheck or lint. No tracked edits. The pre-existing untracked file was left alone.
