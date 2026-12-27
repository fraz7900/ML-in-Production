# T-051 narrow review · Astra S · 2026-12-27

**FAIL** at 3087b4e93a3bc3dd8c1b4c24268e12b778279564. Both regressions are against b07e5ae7fdc798d7aa24ad4e42049eb51bca21c8. Both also occur at the older faa74ed440f68e16ea6e5947b8979b98abc948d1. The review brief requires preserving detections from both revisions. No product change is alleged.

## Reproduction

From the root at this head with this directory at `data/dressfix4-s`, existing dependencies, Node 24.21.0, local PostgreSQL and Redis and the assigned database name free, run the following for just the two findings.

```sh
node data/dressfix4-s/run.cjs first preaccept stale
```

Run without arguments for all comparisons. One worker, `--no-fsModuleCache`. The driver creates and drops only yaarian_dressfix4s_test on loopback. All three review invocations dropped it. The source of each test comes from git show in memory. Each TEST line prints the revision, mode, file and first 12 hex digits of the original SHA-256. PROBE lines show execution. Inspect each log, since expected failures do not fail the driver. Vitest can display current disk lines for transformed sources. Use the original file lines below.

## F-T-051-770 · lost immediate reuse

The stale variant in probe.mjs models an erroneous cleanup period. After response finish the server treats the connection as busy for another 150 ms and destroys it on a new request or upgrade during cleanup. The fault never consults a test name, path or revision. In stale-upgrade-b07e5ae7.log the second /v1/catalog and /v1/events checks both see true. HTTP 200 and WebSocket 101 are missing. In stale-upgrade-HEAD.log and stale-upgrade-faa74ed4.log both see false after cleanup and both tests pass. At lines 244 and 295 every second write now waits 300 ms even after the first reply is visible. Keep both immediate and delayed reuse as separate inputs to each case, including the post-reply holds.

## F-T-051-771 · sampling before acceptance

The first variant runs only “no answer at all”. It starts the existing wait, stalls the worker synchronously for 600 ms while the timer runs, then awaits that same wait. A passive connection counter records acceptance. No product fault. Compare first-upgrade-b07e5ae7.log (accepted at sample 1, green) with first-upgrade-HEAD.log and first-upgrade-faa74ed4.log (0, red). Lines 152–153 can read held before acceptance. letGo runs too late to protect that assertion. The preaccept variant selects both rows. On head and faa74ed4 the long unread response failed first and the no-answer row passed second. Both passed on b07e5ae7. Scheduling matters, so use the isolated case too. A bounded acceptance check before starting the single 500 ms pause would protect both rows without counting 50 more turns during the server timeout.

## Other observations

| Mode | b07e5ae7 | Head |
|---|---|---|
| clean | not run | 3 upgrade and 9 talk cases passed |
| cut, 500 ms from first finish | HTTP missed it, WebSocket failed | Both failed with held 0 |
| early, 2200 ms upgrade timeout | failed, 1709 ms left | failed, 1707 ms left |
| stall, 600 ms starting 200 ms into wait | failed, 1917 ms left | passed, 2211 ms left |
| busy, outside holder of (0,0) for 4200 ms | 503 and not run, then 200 and 201 | Same, passed |
| exclusive, cancel and decline | lost the observed wait | Both reported advisory instead of transactionid |
| nokeys, closing of asker | lost the observed wait | Reported transactionid instead of advisory |
| short, 150 ms then transaction holds key 4242 | 5 of 6 failed | Only daily limit failed. All five expected locks plus 4242,-2063847308 ExclusiveLock |
| released, same delay with the extra key unlocked before create proceeds | daily limit failed | passed. Keep the exact five-lock comparison |

The 10 s polls in accept-beside and block-closing and the 5 s routes poll remain bounded. A yes can time out inside the poll. The busy and wrong-lock runs distinguish these paths. No new case timeout observed. The initial CI cause remains unknown.

Ran git diff --check for the whole follow-up. Did not run full suites, README checks, lock scan, typecheck, lint or CI. Old statuses outside this delta use the previous review records. No tracked changes. Existing untracked debug file untouched.
