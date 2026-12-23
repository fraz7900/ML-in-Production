test(yaarian): a late look no longer decides a test (T-047 S5)

Branch `agent/T-047-s5-steady-tests`, from `b4519a2f` (S4) with `8fc93ab2` (S3 after its last pass) merged in.
Point 5 is stacked on it in `agent/T-047-s5b-short-waits`.

Test code only, except one signature in `app.ts`: `createAppPool` takes an optional connect limit; the default is still
2500 ms and a test says so. No package, no migration, nothing in `packages/shared`.

Size without the merge: 332 lines added, 121 removed; 272 and 61 if re-indentation is ignored. That is past 330, so
point 5 (44 added, 13 removed) is its own branch.

## The merge
Two conflicts, not three: `pr139-r3-repro` merged by itself.
- `join-removal`: S4's 3 s budget and holds, with S3's recorded pool, limit check and clean-up. The second wait's limit
  is now judged against 3000 ms less the first wait (S3 had 650).
- `pr139-r2-repro`: the imports of both (S4's `running`, S3's recording pool).

## Late rounds
A test that holds a lock and looks from outside proves nothing when the look came too late. Such a round is now tried
again with fresh state, three rounds at most, then `this computer was too slow to try it`, with each round's reason
(`judged-rounds.ts`, with its own test). Every round also checks what a correct server can never show however late the
computer is; that is red at once, late or not. Lateness excuses only what lateness can cause.

| Test | A round is too late when | Why that number | Red even in a late round |
|---|---|---|---|
| uncertain listing (201, 261, 225) | the first lock is let go more than 2.5 s after the request was sent, or the process stood still over 0.5 s | 3 s budget - 0.5 s to reach the second lock | 204 or `done` once the wait was seen; a second limit of 0, or above 3000 ms less the first wait |
| `pr139-r2` and `r3` 1141, first wait (not seen) | two looks more than 4 s apart | the child waits 5 s; 5 - 1 = 4 | the child serves, or the era is written |
| the same, second wait (not seen) (183, 202) | the first lock was let go more than 3.5 s after its wait began, or two later looks more than 1.5 s apart | 5 s budget - 3.5 = 1.5 s left to see the second wait | the same |
| `consent-era` ONE budget (221) | the fence is let go more than 2.5 s after the call, or the process stood still over 0.5 s | 3 s budget - 0.5 s; the upper limit leaves 1 s | the barrier succeeds, the era is written, or it gives up early |
| offer expiry (point 5) | the owner row is let go 1 s or more after the request | the consent budget gives a lock wait 1 s | an expiry at or after release + 60 s |

## Other points
| Finding | Change |
|---|---|
| 262 | A lock or statement limit of 0 is refused (`recording-pool.ts`, `join-removal`) |
| 222 | New test in `budget.test`: the server's `statement_timeout` equals its `lock_timeout`, and is at most the budget. No elapsed time involved. The old elapsed test is unchanged |
| 224 | A startup child that was killed says so: the signal, and whether "up" was seen |
| 223 | `test-db.ts` waits 5 s on all three connections, the one `migrate` opens included |
| 186 (point 5) | token 404: judged on whether anything waits for the held row, not on a 1.5 s race. Offer expiry: judged against the moment the lock is let go, not against 150 ms. The third place (`consent-era`) is 221 above |

## Old faults
Each run puts a fault or a delay into a scratch copy, one test at a time, with `--fsModuleCache=false`. "Late" delays
act in the first round only. "Repeated" means that round was not judged and the second one was.

| Test | Fault | In time | Late |
|---|---|---|---|
| uncertain listing | none | green | look 0.45 s: green; look 2.6 s, or standstill 0.7 s: repeated, green |
| | a fresh limit for each wait | red | look 2.6 s: repeated, red. Standstill 0.7 s: red at once |
| | the same, and no overall deadline | red | look 2.6 s: repeated, red. Standstill 0.7 s: red at once (204) |
| | second limit 0 | red | look 2.6 s: repeated, red |
| | no second limit set | red | look 2.6 s: repeated, red |
| `pr139-r2` 1141 | none | green | second look 2.6 s, or first answer 2.6 s: repeated, green |
| | lock waits of 1 ms | red | first look 8 s: repeated, red |
| | a fresh 5 s for each wait | red | second look 2.6 s: in time (the wait is still there), red |
| | no barrier | red | |
| `pr139-r3` 1141 | none | green | second look 2.7 s: repeated, green |
| | no statement timeout | red | second look 2.7 s, or first answer 1.8 s: in time, red |
| ONE budget | none | green | look 1.5 s: green; answer 1.2 s: repeated, green |
| | a fresh budget for each wait | red | look 1.5 s: red; answer 1.2 s: repeated, red |
| 1421, 1161, reset statements | lock limit 0 (1421 also: statement limit 0) | red | |
| budget, limits | statement limit 250 ms above the lock limit | red | |
| pool default | default connect limit 5 s | red | |
| startup child | hangs after "up"; never says "up" | red, names the signal and "up" | |
| connect (every new connection 3 s late) | none | green | |
| | `test-db.ts` back to 2.5 s; `migrate`'s connection left at the default | red | |
| token 404 (point 5) | none; a correct reply 2 s slow | green | |
| | the request locks, or waits 0.7 s for, the caller's account row | red (the 0.7 s wait passed the old test by its limit of 1.5 s) | |
| offer expiry (point 5) | none | green | answer 0.5 s: green; 1.2 s: repeated, green |
| | expiry sealed after the wait | red | look 1.2 s: repeated, red |

The 0.7 s remark in the token row is from the old limit; the old test was not run against that fault.

## Corrections to S3 and S4
The old texts stay as they are.
- S3 said the 10 s check of the child-process tests would notice an extra second in the child's limits (263). That is
  not true: with one second more on the whole budget `r3` 1141, `r3` 1401 and `r2` 1141 stay green. They notice only a
  total past 10 s, and `r2` 1141 has no 10 s check of its own, only Fastify's deadline in the child.
- S4 did not name one changed test (225): `F-T-029-502` in `budget.test` uses the same constant, so its budget also
  went from 300 ms to 2 s and it takes 2 s instead of 0.3 s.
- S4 did not name one limit (225): the uncertain listing stayed green with its fault when the look came 2.6 s late.
  Such a round is now repeated.

## Still at risk
- The child of `pr139` 1141 and 1401 shares Fastify's 10 s between migrations and barrier: a slow enough migration pass
  still gives `startup_failed` on correct code.
- A late round is recognised from the test's own looks and standstills. If only Postgres or the child process stands
  still, a round can count as in time: about 0.5 s or more at the wrong moment can then turn correct code red. It
  cannot turn a fault green.
- `r3` 1141 and 1401 still have their 10 s upper limit, and `budget.test` its elapsed limits.

## Runs under load
Ten rounds of the changed tests only, picked by name, on S5b (which contains S5): one file at a time, one worker, order
rotated, 4 busy processes for the whole of each round. All 18 tests green in every round (13 changed, 5 of the helper).

One round in 51 was late and tried again: in round 4, ONE budget let its fence go 2802 ms after the call (limit 2500).
The test process had not stood still (1 ms); the next try was in time and green. The helper's own tests, which play
late rounds on purpose, are not counted. Five tests use late rounds, so there were 50 judged rounds and 1 late one.

| Round | Seconds | Load average at its end | Late rounds |
|---|---|---|---|
| 1 | 48 | 4.0 | 0 |
| 2 | 47 | 5.8 | 0 |
| 3 | 46 | 5.3 | 0 |
| 4 | 52 | 5.8 | 1 |
| 5 | 50 | 8.3 | 0 |
| 6 | 51 | 7.4 | 0 |
| 7 | 48 | 6.8 | 0 |
| 8 | 48 | 5.7 | 0 |
| 9 | 47 | 7.0 | 0 |
| 10 | 50 | 9.4 | 0 |

The count of late rounds comes from a scratch copy with one added line that notes each round; no other difference.

## Checks
Typecheck, lint and `bash scripts/check.sh` pass. On S5 nine backend test files pass one at a time (187 tests); on S5b
`backend.test` and `consent-v3-routes.test` pass (103). Not run: the full suite, CI.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
