test(yaarian): a lock limit is judged against what is left of the budget (T-047 S5c)

Branch `agent/T-047-s5c-rest-of-budget`, from `cbd719b5` (S5b; it holds S3, S4 and S5). Decision D-457, question 7a.
Test code only. No package, no migration, nothing in `packages/shared`. 46 lines added, 20 removed.

| Point | Change | Test |
|---|---|---|
| F-T-047-182, 342 | `recording-pool.ts` notes for each statement the time that had surely passed when it was sent (from the first `connect()` to the last reply before it: the checkout or a statement's). Each limit is at most the budget less that time; the statement limit 250 ms more. Call sites are unchanged; one recording pool per server call | `expectEraLimitsWithin`: `pr139-r2` 1161, `pr139-r3` reset statements and 1421 |
| F-T-047-302 | The offer expiry is compared with the time taken just before `COMMIT` is sent, not after its reply | offer expiry, `consent-v3-routes` |
| F-T-047-303 | A standstill of the test process over 0.5 s repeats the round (`watchStandstill`) | the same |
| F-T-047-301, 341 | A wait that was not seen is put down to the computer only if two looks were over 0.9 s apart, or if the reply was 503 (the request's 2 s ran out before it reached the row); otherwise the test says `no lock wait seen on the owner row` | the same |

## Faults
Each was put into the code for one run, with `--fsModuleCache=false`, and taken out again.

| Fault | Delay | Result |
|---|---|---|
| the first read gets 1 s too much | checkout 1.1 s late | red: 1891 ms set, 892 ms left |
| none | checkout 1.1 s late | green |
| the first read gets 1 s too much | none | red: 2995 ms set, 1996 ms left |
| offer expiry sealed with the time of sealing | reply to `COMMIT` 100 ms late | red |
| arrival time taken after the wait | reply to `COMMIT` 100 ms late | red |
| none | reply to `COMMIT` 100 ms late | green |
| none | test process stands still 1.95 s after the release, first round | repeated (`stood still 1910 ms`), green |
| the write fails before it reaches the lock | none | red in round 1: `no lock wait seen on the owner row` |
| none | the request's connection 2.1 s late, first round | before 341: red. Now repeated (`gave up (503)`), green |
| the first read gets 1 s too much | reply to `BEGIN` 1.1 s late | before 342: green. Now red: 1890 ms set, 890 ms left |
| none | reply to `BEGIN` 1.1 s late | green |

After the 341 and 342 changes, the 500 before the lock was run again (red in round 1), and the 1 s too much with the
checkout 1.1 s late (red: 1888 ms set, 889 ms left). The other rows above them were run on `3b388d4a`.

## Not changed
The same "too slow" message for a server that never waits can still come from `consent-era` (ONE budget) and
`join-removal` (uncertain listing). This slice repairs the offer test only.

## Checks
On `608f522d`: typecheck, lint and `bash scripts/check.sh` pass, and the five backend test files that use the changed
helpers pass one at a time (78 tests). The full suite and the load rounds were not run again.

Full backend suite, once, on `3b388d4a` (`--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`): 139 test files
passed, 1 skipped (140); 1519 tests passed, 10 skipped (1529); none failed; 384 s. Not run: e2e (only tests changed), CI.

## Runs under load
Ten rounds on `3b388d4a`: `consent-v3-routes` whole (17 tests) and the three tests with the limit check (`pr139-r2` 1161, `pr139-r3`
reset statements and 1421). One file at a time, one worker, order rotated, 4 busy processes per round. All green in
every round, 79 to 81 s per round, load average 4.6 to 7.5, no round repeated as late.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
