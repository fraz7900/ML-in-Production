test(yaarian): more server tests that no longer depend on a fast machine (T-047 S3)

Test code only: seven files (two of them new small helpers, `pr139-lock-wait.ts` and `recording-pool.ts`), 167 lines
added and 40 removed. No product code and no shared test setting changed.

## Judging the limit, not only the time
A budget that the server hands out too generously can hide behind a wider time limit or a late release. Where the
server runs in the test process, the test now records its SQL and checks the limit each wait is given. A busy computer
can only make that limit smaller. The time limits stay, to show that the call ends at all.

| Test | Check |
|---|---|
| uncertain listing | Every `lock_timeout` after the first wait is at most 650 ms minus what that wait used |
| `pr139-r3`, 1421 and reset statements; `pr139-r2`, 1161 | Every lock limit is at most the budget, every statement limit at most 250 ms more |

The `pr139` 1141 and 1401 tests run the server as a child process, so its limits are not visible to them; their 10 s
check is what would notice an extra second there.

## Changes

| Test | Before this slice | Now |
|---|---|---|
| `join-removal`, uncertain listing | Locks let go 450 and 900 ms after a timer started before the request | Let go 150 and 700 ms after the decision is seen waiting. No wait seen within 10 s: red with a message. Locks always let go |
| `join-check`, changing generation | Name and comment said the budget ended the retries | They claim the lower time bound and more than one look. No code change |
| `pr139-r2`, 1141 | Gave up after 9.5 s without seeing a lock wait | Both waits must be seen, and a missing one is named. Holds of 2.6 and 3.5 s count from the start of the wait |
| `pr139-r2`, 1161 | 300 ms budget | 5 s; the row stays held, so a barrier that waits still fails |
| `pr139-r3`, 1141 and 1401 | 10 s limit counted from the spawn, including the start of `tsx` | Counted from the start of the first lock wait, which must be seen |
| `pr139-r2`/`r3`, child process | Killed after 16 s | Killed after 25 s. A start 12 s late needs more than 16 s, and the pool closes idle holders at 30 s |
| `pr139-r3`, reset statements | Budget 500 ms, slow statement 1 s | Budget 1.5 s, slow statement 3 s (the fault allows at most 1.75 s, factor 1.7) |
| `pr139-r3`, 1421 | Budget 500 ms, settles within 850 ms, lock held 3 s | Budget 2 s, settles within 3.5 s (under two budgets), lock held 5.5 s (factor 1.57) |
| `consent-migration` | 15 s test limit | 40 s. It runs all migrations and measures no time; alone the file takes about 2 s |

## Proof
In a scratch copy, one worker. Each fault and delay was put in on purpose.

| Test | Faults that turn it red | Delays on correct code that leave it green |
|---|---|---|
| uncertain listing | a fresh budget per wait, also with the second lock let go 160 ms or 1 s late; the same with no deadline check, also with the look 300 ms late; a failing look; no answer | request 450 ms late; look 300 ms late; second lock let go 1 s late |
| r2 1141 | 1 ms lock waits; budget per wait, also with the first look 1.8 s late; no barrier | first look 1.8 s late; second look 2 s late; start 12 s late |
| r2 1161 | same-era read takes a row lock; the plain read gets one second more | read 400 ms late |
| r3 1141 | no statement timeout; no barrier | start 6 s or 12 s late |
| r3 1401 | read outside the error mapping; no barrier | start 10 s late |
| r3 reset statements | long statement timeout not restored; barrier locks get one second more | locks 700 ms late |
| r3 1421 | the plain read gets one second more; read outside the budget | settling 500 ms late; read 400 ms late |
| consent-migration | (time limit only) | each migration run 6 s late |

## Time of each file, alone, one worker

| File | Before | After |
|---|---|---|
| `consent-migration` | 2.1 s | 2.2 s |
| `pr139-r2-repro` | 9.0 s | 8.2 s |
| `pr139-r3-repro` | 19.4 s | 23.8 s |
| `join-removal` | 21.3 s | 20.1 s |
| `join-check` | 19.0 s | 17.3 s |

`pr139-r3` is longer because of the reset test and the longer budget and lock hold in 1421.

## Runs under load
On the final version: ten rounds of `join-removal`, `pr139-r2-repro` and `pr139-r3-repro`, one worker, order rotated,
with 4 busy processes for the first minute of each round. All 30 file runs green, all started while the busy processes
were running. Load average 6.2 to 13.1, with other agents running tests.

| File | Time per run |
|---|---|
| `join-removal` | 20.4 to 22.8 s |
| `pr139-r2-repro` | 8.3 to 9.8 s |
| `pr139-r3-repro` | 23.9 to 27.4 s |

`consent-migration` and `join-check` have not changed since their ten earlier rounds, all green.

## Still at risk in the changed tests
Slow migrations inside the child process: they share Fastify's 10 s with the barrier's 5 s, so a migration pass about
5 s slower can turn the `pr139` 1141 and 1401 startup tests red with `startup_failed` on correct code. The schema is
already migrated there, so the pass is normally short.

**Not solved:** `pr139-r2` 1141 looks for the second lock wait from outside the child process. A look 2.6 s late finds
the barrier already gone and turns the test red on correct code (the room is about 2.4 s). Judging the limit instead
would need code loaded into the child.

## Same pattern elsewhere (listed, not changed)
Likelihood is a judgement from the margins in the code, not measured.

| Where | What can go wrong | Likelihood |
|---|---|---|
| `app.test.ts:37,48` | A backend child process is killed after 2.5 s, start-up included | high |
| `consent-era.test.ts:133,173` | 200 ms budgets | medium to high |
| `consent-era.test.ts:159` | 1.2 s budget; elapsed time under budget plus 350 ms | medium to high |
| `backend.test.ts:1986` | Two replies raced against 1.5 s | medium |
| `consent-v3-routes.test.ts:323` | 150 ms between a timestamp taken before setup and the sealing of a 60 s offer | medium |
| `budget.test.ts:47` | 300 ms budget, elapsed under 430 ms | medium to high |
| `test-db.ts:17,34` | 2.5 s to connect to Postgres, used by every database suite | medium |
| `auth/session-deadline.test.ts:61,99,111,133` | Upper limits of 0.9 to 2.8 s on elapsed time | medium |
| `backend.test.ts:370-377,1695` | Elapsed time under 0.5 to 1.5 s | medium |
| `cleanup-lock-mode.test.ts:70`, `friend-request-expiry.test.ts:39,51`, `admission-review-901.test.ts:80` | Replies or elapsed time under 1 to 1.5 s | medium |
| `beforeAll` limits of 15 s | They cover the same migrations that `consent-migration` now gets 40 s for | low to medium |
| `consent-v3-routes.test.ts:84,366` | Elapsed time under 2.25 and 2.5 s | low to medium |
| `consent-v3-delivery.test.ts:189,193` | Gives up waiting after 4 s | low to medium |
| `consent-v3-mint-facts.test.ts:270` | Two reads may differ by less than 600 ms | low to medium |
| `join-removal.test.ts`, other tests | The 5 s default test limit of vitest | low |
| `admission.test.ts:73`, `pool-isolation.test.ts:52`, `media.test.ts:257,273,286`, `stale-room.test.ts:148`, `webhook-intake.test.ts:262` | Elapsed time under 2 to 4 s | low |

## Checks
`npm run typecheck`, `npm run lint`, `bash scripts/check.sh` pass.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
