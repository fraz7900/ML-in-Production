# T-051 round 2, Astra S

**FAIL at b07e5ae7fdc798d7aa24ad4e42049eb51bca21c8.** F-T-051-761 is the only gate. The wrong-lock test still fails, but loses the diagnostic explicitly required by the 760 addition.

## Replay

Use this folder as `data/dressfix3-s` in a worktree at that head. From its root with Node 24.21.0, existing dependencies and local PostgreSQL and Redis running, run these in sequence with the assigned database name free.

```sh
node data/dressfix3-s/run.cjs
node data/dressfix3-s/talk.cjs
```

Each driver creates and drops only `yaarian_dressfix3s_test` by name using the local maintenance connection. Both drops succeeded. Each uses one worker and `--no-fsModuleCache`. The drivers record expected failures, so compare the logs below. TEST identifies the loaded test. REVIEW and the ARM/CUT, DELAY and WRONG markers show the paths executed. The plugins change sources only in memory. Base means `faa74ed4`, prev means `fcb7337f`. Product sources match across all three commits.

## Lock observations

- **761** — Compare `accept-beside-{prev,head}-exclusive.log`. The only product change is an exclusive pair lock in `endTalkRequest` instead of shared. Previously the test reported advisory instead of transactionid with replies 200 and 409. At head the second request waits until the first transaction gives up. Its 3 s budget expires inside the 10 s poll. Both cancel markers appear, yet the assertion at line 210 says the second request did not run and shows no wait. The catch at lines 140–144 discards the error even for cancel. The guarded closing retry in `unlessGivenUp` does not apply to cancel. For a closing, retries still require an outside holder of (0,0) and a 503, at most three attempts.
- Six clean cases passed across accept-beside, block-closing and routes. In `routes-head-skipquick.log` the quick request skipped talk keys. Both tests failed as intended, one on [201,201] and the other on an empty wait. The explicit key comparisons remain. The end tests keep the two named blockers and the 5 s harness limit, also used by routes. Block-closing and accept-beside keep 10 s. The tests give creates 30 s. The tuple case now checks the kind at each park. The cause of the CI sample remains unknown.

## Upgrade observations

| Log stem | Result |
| --- | --- |
| head-clean, head-stall | 13/13 passed each. The stall blocked the worker for 400 ms after each initial client write. Both runs emitted listener warnings on the shared pool or client. |
| head-retain | Suppressing deletion of the answered socket in app.ts failed the WeakMap test. |
| head-delay417 | Delaying 417 by 650 ms failed with 100 present and 417 missing. |
| head-reuse, head-late, head-wrong | Both 180 ms cuts failed the held check. The 650 ms refusal and the 409 each failed the status check. |
| head-left500, head-idle100 | An unconditional timer from HTTP finish at 500 ms failed WebSocket reuse. At 100 ms both failed. These variants do not implement an idle-only timer. |
| base-http500, head-http500 | **762** — Limit the timer to the first ordinary discovery response. HTTP failed on base and passed at head. The cut saw destroyed=false on base and true at head. WebSocket passed both. |
| base-edge, head-edge | **763** — With no added load, the 305 ms 417 failed on base and passed at head. The precise boundary varies with scheduling. |

The requested 30, 50, 100 and 350 turns include a final read. Acceptance has a separate 5 s bound. The second replies have an additional 300 and 1000 ms hold. The stall experiment covers the selected placement only. Release and shutdown still use elapsed time.

I inspected the delta and full PR, including README steps and call paths, and ran `git diff --check faa74ed4..HEAD`. I did not execute README commands or tests, the complete suites, load runs, lock scan, typecheck, lint or repository CI. No tracked changes. The existing untracked debug test was left alone.
