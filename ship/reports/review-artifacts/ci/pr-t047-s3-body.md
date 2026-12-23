test(yaarian): more server tests that no longer depend on a fast machine (T-047 S3)

Test code only, five files, about 80 changed lines. No product code and no shared test setting changed.

## Changes

| Test | Before | Now |
|---|---|---|
| `join-removal`, uncertain listing | Locks let go 450 and 900 ms after a timer started before the request | The same schedule, started when the decision is seen waiting for the first lock |
| `join-check`, changing generation | Name and comment said the budget ended the retries | They claim the lower time bound and more than one look. No code change |
| `pr139-r2`, 1141 | Gave up after 9.5 s without seeing a lock wait, also when the barrier had already ended | Looks until the wait is seen or the child has ended |
| `pr139-r2`, 1161 | 300 ms budget | 5 s; the row stays held, so a barrier that waits still fails |
| `pr139-r3`, 1141 and 1401 | 10 s limit counted from the spawn, including the start of `tsx` | Counted from the first lock wait seen |
| `pr139-r2`/`r3`, child process | Killed after 16 s | Killed after 30 s. It only ends a hang; with a start 12 s late the 16 s limit still turned both 1141 tests red |
| `pr139-r3`, reset statements | Budget 500 ms, slow statement 1 s | Budget 1.5 s, slow statement 3 s (the fault allows at most 1.75 s, factor 1.7) |
| `pr139-r3`, 1421 | Settles within 850 ms, lock held 3 s | Settles within 2 s, lock held 4 s (factor 2) |
| `consent-migration` | 15 s test limit | 40 s. It runs all migrations and measures no time; alone the file takes about 2 s |

## Proof
In a scratch copy, one worker, old and new test side by side. Each delay was put in on purpose.

| Test | Old, with delay | New, same delay | Fault put back | Old and new with the fault |
|---|---|---|---|---|
| uncertain listing | request 450 ms late: red (204) | green | decision budget per wait and no deadline check before commit | both red |
| r2 1141 | start 12 s late, or second look 2 s late: red | green | lock budget per wait | both red |
| r2 1161 | read 400 ms late: red | green | same-era read takes a row lock | both red |
| r3 1141 | start 6 s or 12 s late: red | green | no statement timeout | both red |
| r3 1401 | start 10 s late: red | green | read outside the error mapping | both red |
| r3 reset statements | locks 700 ms late: red | green | long statement timeout not restored | both red |
| r3 1421 | settling 500 ms late: red | green | read outside the budget | both red |
| consent-migration | each migration run 6 s late: red (15 s limit) | green | (time limit only) | |

## Time of each file, alone, one worker

| File | Before | After |
|---|---|---|
| `consent-migration` | 2.1 s | 2.2 s |
| `pr139-r2-repro` | 9.0 s | 9.0 s |
| `pr139-r3-repro` | 19.4 s | 22.8 s |
| `join-removal` | 21.3 s | 21.8 s |
| `join-check` | 19.0 s | 17.3 s |

`pr139-r3` is longer because of the reset test and the longer lock hold in 1421.

## Runs under load
Ten rounds of the five files, one worker, order rotated, with 4 busy processes for the first minute of each round: all
50 file runs green. 43 started while the busy processes were running, 7 after. Load average at the end of a round was
4.4 to 5.9. Other agents ran small test files at the same time.

| File | Time per run |
|---|---|
| `consent-migration` | 1.8 to 3.5 s, once 5.9 s |
| `pr139-r2-repro` | 8.5 to 10.1 s |
| `pr139-r3-repro` | 21.9 to 23.5 s |
| `join-removal` | 20.4 to 21.0 s |
| `join-check` | 16.6 to 17.6 s, once 21.9 s |

## Same pattern elsewhere (listed, not changed)
Likelihood is a judgement from the margins in the code, not measured.

| Where | What can go wrong | Likelihood |
|---|---|---|
| `app.test.ts:37,48` | A backend child process is killed after 2.5 s, start-up included | high |
| `test-db.ts:17,34` | 2.5 s to connect to Postgres, used by every database suite | medium |
| `auth/session-deadline.test.ts:61,99,111,133` | Upper limits of 0.9 to 2.8 s on elapsed time | medium |
| `backend.test.ts:1695` | Elapsed time under 1.5 s | medium |
| `consent-v3-routes.test.ts:84,366` | Elapsed time under 2.25 and 2.5 s | low to medium |
| `consent-v3-delivery.test.ts:189,193` | Gives up waiting after 4 s | low to medium |
| `consent-v3-mint-facts.test.ts:270` | Two reads may differ by less than 600 ms | low to medium |
| `join-removal.test.ts`, uncertain listing and others | The 5 s default test limit of vitest | low |
| `admission.test.ts:73`, `pool-isolation.test.ts:52`, `media.test.ts:257,273,286`, `stale-room.test.ts:148`, `webhook-intake.test.ts:262` | Elapsed time under 2 to 4 s | low |

## Checks
`npm run typecheck`, `npm run lint`, `bash scripts/check.sh` pass. Each of the five files passes alone (78 tests in all).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
