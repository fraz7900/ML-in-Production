# T-051 D-590 • Astra S

**FAIL • F-T-051-780 • MAJOR regression against b07e5ae7 under criterion 5.**
Run just `node data/dressfix5-s/gap.cjs` to reproduce. The no-answer case
stalls for 600 ms in a connection listener after the test timestamps TCP
acceptance and before app.ts:143 arms the idle timeout on upgrade. Each
pair differs only in the timeout, 3000 ms or 2200 ms. The listener logs
closure independently. The original assertions are intact.

| Test version | 3000 ms control | 2200 ms fault | Observation with fault |
| --- | --- | --- | --- |
| faa74ed4 | pass | pass | 2214 ms after sample |
| b07e5ae7 | pass | **fail** | 1710 ms after sample, required over 2000 |
| 3087b4e9 | pass | pass | 2224 ms after sample |
| 2ab2f00a | pass | pass | closed 2803 ms from acceptance, timeout fired 2201 ms from arming |

The head credits the stall toward the lower bound even though the upgrade
timer has yet to start. b07 started its 50 turns after the acceptance poll
resumed. It still distinguished the two servers under this schedule. Keep
the bounded acceptance wait and measure the minimum from the observed
upgrade as well. This concerns test coverage only.

## Other results

All seven selected clean cases passed. stale failed both immediate rows.
cut, first500 and left_timer failed both delayed rows and immediate WebSocket.
http500 affected only delayed HTTP as expected. reuse failed all four.
first, preaccept and both three-offset stall series passed. early and
early2300 failed on no answer, including early2300 with the 200 ms stall.
early450 failed both rows. limit2400 failed on every version and never
failed on the head at the non-null assertion. short_yes passed.

Review head `2ab2f00a7529457ddfd85067dcb6ba60c10b4d44`. The only changes since
`3087b4e93a3bc3dd8c1b4c24268e12b778279564` are the two test files in scope.

Run from the worktree root with this folder under `data/dressfix5-s/`, Node 24,
existing workspace dependencies, local PostgreSQL and Redis, and the assigned
database name free. Run these in order, one at a time.

```sh
node data/dressfix5-s/run.cjs
node data/dressfix5-s/gap.cjs
```

Each driver checks the head and loopback host, creates only
`yaarian_dressfix5s_test`, uses one Vitest worker and `--no-fsModuleCache`,
and drops that database by its full name in a finally block. Each test comes
from git show and is transformed in memory. TEST lines identify the version,
mode and original source SHA-256. See PROBE, LOADED, ARM/CUT, REVIEW and
fault_ran lines for execution. Expected test failures do not fail the driver.
Vitest excerpts can show the on-disk head for old sources. Each command can
take mode names as arguments to run just those probes.

## Comparison of the changed lines

* upgrade.test.ts 22–42 extracts the b07 and 3087 acceptance loop with the same
  5 s bound, 10 ms polls and expected counts. The observation loop still gets
  its own turns and final read. faa had fixed sleeps and no acceptance counter.
* Lines 155–161 keep the single 500 ms pause of faa and 3087 but wait for
  acceptance first as b07 did. The 50 observation turns of b07 are gone here.
  All versions check one held socket and allow letGo 9 s with 50 ms polling.
  Previously the test required over 2 s after the sample. Now it requires a
  non-null result and over 2.5 s since the TCP connection event.
* Lines 246–256 and 293–309 keep b07 immediate reuse and 3087 delayed reuse.
  faa waited 300 ms from starting the client, then sampled 300/1000 ms after
  writing again. Now both variants check the first status within 300 ms, write
  immediately or 300 ms after observing it, require 200/101 within 300/1000 ms
  and keep the full additional 300/1000 ms hold and exact count. The WebSocket
  rows have different handles and each requires a parsed registration reply.
* accept-beside.test.ts 284 now requires the single advisory wait for
  (777, hashtext(current_schema())) with objsubid 2. The 10 s limit stays.
  The unrelated 150 ms wait on 4242 was observed as test_gate false before true.

## Probe scope

The prior Astra and Opus probes are adapted through probe.mjs. The clientstall
series schedules the stall when starting the client. The stall series starts
the clock at the actual pause. first and preaccept stall after starting the
bounded acceptance wait. The new limit2400 and never probes change the idle
timeout to 2400 ms or disable it. gap.mjs runs the same 2200 ms fault as early
with a controlled stall at the connection event and a matched healthy control.

Only focused upgrade and three-closing tests ran. Older findings outside the
delta are carried forward. Full suites, README tests, lock scan, typecheck,
lint and CI were outside this review.
