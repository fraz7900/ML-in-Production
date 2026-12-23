test(yaarian): the tests most likely to fail next on a busy computer (T-047 S4)

Test code only: seven files, 62 lines added and 39 removed. No product code and no shared test setting changed.

## Changes

| Test | Before | Now |
|---|---|---|
| `app.test`, the two `DEPLOY_ENV` startups | Child killed 2.5 s after the spawn | 10 s from the moment the child says, on a separate file descriptor, that Node and `tsx` are up; 30 s at the outside; test limit 40 s |
| `join-removal`, uncertain listing | Budget 650 ms, locks let go 150 and 700 ms after the look | Budget 3 s, locks let go 0.6 and 3.3 s after the look |
| `pr139-r3`, 1141 | Only the first wait required, held 3.4 s from the look | As round 2: the first two waits required, held 2.6 and 3.5 s from the start of each wait |
| `consent-era`, fence held too long (133) and equal era (173) | 200 ms budgets | 2 s. The row stays held, so the faults still show |
| `consent-era`, one budget (159) | Budget 1.2 s, fence let go by a timer after 500 ms, elapsed under budget + 350 ms | Budget 3 s, fence let go 2 s after the wait started (which must be seen), elapsed under budget + 1 s (the fault adds 2 s) |
| `budget.test`, one statement waiting twice (47) | Budget 300 ms, locks 280 and 560 ms, elapsed under 430 ms | Budget 2 s, locks 1.5 and 3 s, elapsed under 2.4 s (a 500 ms slack fault gives 2.5 s). Its control uses a 6 s budget |
| `pr139-lock-wait.ts` | Took the child process | Takes "is the wait still possible", so `consent-era` can use it |

## Proof
In a scratch copy, one worker, old (3dd5dbea) and new side by side.

| Test | Fault put back: new test red | Delay on correct code: new green | Same delay, old test |
|---|---|---|---|
| `app.test` | no deploy check; a child that hangs once up | 4 s before "up"; 4 s after | red |
| uncertain listing | budget per wait with no deadline check, also with the look 2 s late | look 0.7 and 2 s late; request 450 ms late | red for the late look, green for the late request |
| `pr139-r3` 1141 | no statement timeout, also with the first look, or its answer, 1.8 s late | first look or answer 1.8 s late; second look 2 s late; start 12 s late | green on correct code, and also green with the fault in place (the miss) |
| 133 | lock timeout not mapped | read 400 ms late | red |
| 159 | budget per wait, also with the look 1.5 s late | read 400 ms late; look 1.5 s late; outcome seen 500 ms late | red for the outcome seen late, green for the other two |
| 173 | same-era read takes a row lock | read 400 ms late | red |
| 47 | lock timeout without statement timeout; 500 ms statement slack | outcome seen 200 ms late | red |

For 159 the old test was not red with a read 400 ms late; what it could not stand was a late look at its own result.

## Time of each file, alone, one worker

| File | Before | After |
|---|---|---|
| `app` | 3.3 s | 3.7 s |
| `budget` | 2.9 s | 9.1 s |
| `consent-era` | 10.6 s | 13.9 s |
| `join-removal` | 21.7 s | 24.3 s |
| `pr139-r3-repro` | 23.8 s | 25.2 s |

The longer times are the price of the larger budgets: each of these tests waits for its budget to run out.

## Runs under load
Three rounds of the six changed test files, one worker, order rotated, with 4 busy processes for the first minute of
each round: all 18 file runs green, 15 of them started while the busy processes were running. Load average at the end of
a round was 3.9 to 5.3. Other agents ran small tests at the same time.

| File | Time per run |
|---|---|
| `app` | 3.0 to 3.8 s |
| `budget` | 8.5 to 10.5 s |
| `consent-era` | 13.9 to 15.3 s |
| `join-removal` | 22.5 to 23.1 s |
| `pr139-r2-repro` | 8.0 to 8.1 s |
| `pr139-r3-repro` | 23.0 to 24.0 s |

## The 2.5 s connect limit in `test-db.ts` (not changed)
Every database suite connects twice with `connectionTimeoutMillis: 2500`. Recommendation: **5 s**, in a change of its
own. It alters nothing while Postgres answers. With Postgres unreachable a suite would fail after 5 s instead of
2.5 s. Both connects together (10 s) still fit inside the usual 15 s `beforeAll` limit, so the error would still name
the connection. At 10 s each, `beforeAll` could time out first and hide the cause.

## Also seen, not changed
`budget.test.ts`, "at zero remaining": a 40 ms budget must survive the checkout of a connection, or the operation never
runs and the count is wrong. Likelihood medium; a judgement from the code.

## Checks
`npm run typecheck`, `npm run lint`, `bash scripts/check.sh` pass. The six test files pass together (77 tests).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
