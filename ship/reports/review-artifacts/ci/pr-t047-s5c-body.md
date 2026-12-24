test(yaarian): a lock limit is judged against what is left of the budget (T-047 S5c)

Branch `agent/T-047-s5c-rest-of-budget`, from `cbd719b5` (S5b; it holds S3, S4 and S5). Decision D-457, question 7a.
Test code only. No package, no migration, nothing in `packages/shared`. 69 lines added, 26 removed.

| Point | Change | Test |
|---|---|---|
| F-T-047-182, 342 | `recording-pool.ts` notes for each statement the time that had surely passed when it was sent (from the first `connect()` to the last reply before it: the checkout or a statement's). Each limit is at most the budget less that time; the statement limit 250 ms more. Call sites are unchanged; one recording pool per server call | `expectEraLimitsWithin`: `pr139-r2` 1161, `pr139-r3` reset statements and 1421 |
| F-T-047-302 | The offer expiry is compared with the time taken just before `COMMIT` is sent, not after its reply | offer expiry, `consent-v3-routes` |
| F-T-047-303 | A standstill of the test process over 0.5 s repeats the round (`watchStandstill`) | the same |
| F-T-047-301, 341 | A wait that was not seen is put down to the computer only if two looks were over 0.9 s apart, or if the reply was 503 (the request's 2 s ran out before it reached the row); otherwise the test says `no lock wait seen on the owner row` | the same |
| F-T-047-321, 401 | The offer test is two cases that share the round. `short hold` (100 ms into the wait) judges the expiry, so one a few hundred ms too late shows. `long hold` (700 ms) judges no expiry, only the reply 200 after a seen wait, so a consent lock cap under that shows | offer expiry, both cases |
| F-T-047-421 (D-469) | Replaces the split under 401: both cases judge the expiry, against the time `COMMIT` is sent less the hold (no earlier than the start of the wait), with 50 ms for the rounding of the clocks | offer expiry, both cases |
| F-T-047-381, 382 | A round is late if the row was let go 1 s or more into the wait, if the time to the release and the longest standstill together reach 1.4 s, or if the process stood still over 0.5 s. The wait in the message is a whole number | the same |
| F-T-047-322 | Any status but 200 or 503 is red in every round, late or not | the same |
| F-T-047-323 | The look for a wait ends after 5 s at the latest, the holder is let go, and the test says a token request did not answer; its own limit is 15 s | token 404, `backend.test` |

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
| consent lock cap 500 ms instead of 1 s | none | before 321: green. Now red: 503 |
| one 500 before the lock, first round | first look 1.2 s late, first round | before 322: green. Now red in round 1 |
| the token route never answers | none | before 323: test timeout, holder not released. Now red with that message, holder released |

On the code of 321 and 322, the expiry sealed with the time of sealing (reply to `COMMIT` 100 ms late) was run again
and is red; right code with the same delay is green.

On the two cases at `0e5a59a2`, both of which judge the expiry:

| Fault or delay | `short hold` | `long hold` |
|---|---|---|
| new arrival time when the wait was over 500 ms | green | red |
| lock cap 500 ms, then a retry with a new arrival time | green | red |
| half of the wait added to the expiry | green | red |
| offer expiry 500 ms too late | red | red |
| offer expiry 200 ms too late | red | red |
| arrival time taken after the wait | red | red |
| the same, reply to `COMMIT` 100 ms late | red | red |
| consent lock cap 500 ms | green | red: 503 |
| one 500, first look 1.2 s late | red | red |
| none, reply to `COMMIT` 100 ms late | green | green |

On the two cases as they were at `a22911d0` (the short hold alone judged the expiry):

| Fault or delay | `short hold` | `long hold` |
|---|---|---|
| offer expiry 500 ms too late | red | green |
| arrival time taken after the wait | red | green |
| the same, reply to `COMMIT` 100 ms late | red | green |
| consent lock cap 500 ms | green | red: 503 |
| one 500, first look 1.2 s late | red | red |
| connection 900 ms late, 450 ms standstill after the release | repeated (`let go 1025 ms after the request, and stood still 423 ms`), green | not run |

After the 341 and 342 changes, the 500 before the lock was run again (red in round 1), and the 1 s too much with the
checkout 1.1 s late (red: 1888 ms set, 889 ms left). The other rows above them were run on `3b388d4a`.

## Not changed
The same "too slow" message for a server that never waits can still come from `consent-era` (ONE budget) and
`join-removal` (uncertain listing). This slice repairs the offer test only.

## Checks
On `0e5a59a2`: typecheck, lint and `bash scripts/check.sh` pass; `consent-v3-routes.test` passes (18 tests); ten rounds
of both offer cases, without added load, are green. The full suite and the load rounds were not run again.

On `a22911d0`: typecheck, lint and `bash scripts/check.sh` pass; `consent-v3-routes.test` passes (18 tests); ten rounds
of both offer cases, without added load, are green. The full suite and the load rounds were not run again.

On `873baf8d`: typecheck, lint and `bash scripts/check.sh` pass; `consent-v3-routes.test` and `backend.test` pass
(103 tests); ten rounds of the offer test alone, without added load, are green. The full suite and the load rounds were
not run again.

On `608f522d`: the five backend test files that use the changed helpers pass one at a time (78 tests).

Full backend suite, once, on `3b388d4a` (`--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`): 139 test files
passed, 1 skipped (140); 1519 tests passed, 10 skipped (1529); none failed; 384 s. Not run: e2e (only tests changed), CI.

## Runs under load
Ten rounds on `3b388d4a`: `consent-v3-routes` whole (17 tests) and the three tests with the limit check (`pr139-r2` 1161, `pr139-r3`
reset statements and 1421). One file at a time, one worker, order rotated, 4 busy processes per round. All green in
every round, 79 to 81 s per round, load average 4.6 to 7.5, no round repeated as late.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
