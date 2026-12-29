# T-056 signin-line, fix pass 1, 2026-12-29

Builder: Sonnet 5.6. Branch `agent/T-056-signin-line`, from `57fa6b923310c043ff77802f65da9926c1a74db9` to
**`f078256271dedf2379296ab5971b0fa38cae688d`** (pushed). `agent/T-056-signin-end` is not touched.

Commits: `7149ccb89` failing tests (730, 740, 741, 742), `c93ffd3fd` the change, `4ae2a75ef` MINOR tests (732, 743, 744, 745), `f07825627` one more test for 730.

## The four MAJOR
| Finding | Change |
|---|---|
| 730 starving back | After 8 places in a row to the front while someone waits at the back (`SIGN_IN_LINE.turns`), the next goes to the back. A place to the back, or nobody waiting there, starts the count again. |
| 740 overdue waiter served | Each waiter keeps its absolute end; at the handover an overdue one is refused as its timer would, and the place goes on. |
| 741 second look kept priority | `markSignedIn` also keeps the line of the request (`requestLine()` in `admission.ts`); `secondLook` forgets the key when the session is gone, closed, suspended or banned, not on 503. `app.ts` and `routes.ts` unchanged. |
| 742 older answer restored it | The running count is now a set of running lookups; a refusal marks those of the same key, and a marked one does not make it known. |

The 401 line of `secondLook` is unchanged: `suspended.test.ts` knows it by its text (my first try renamed a variable and turned that test red).
New public method `counts()`: three numbers (running, front, back), for the tests.

## MINOR
732 (five faults), 743 (storm with waits that run out, counts, timers, listeners), 744 (all fifty really wait), 745 (an answered upgrade is intact when its phone ends it: the test listens after the rule of `app.ts`). 746 is not in this pass. 731 is not in this pass.

## Size
218 added lines over `57fa6b923`: product 61 (`sign-in-line.ts` 51, `barred.ts` 6, `admission.ts` 3, README 1), tests 157. Allowed: about 210; the last 8 are the test a planted fault showed to be missing.

## Checks at `f07825627`
- typecheck exit 0, lint exit 0.
- Named groups (`src/auth src/admission src/consent-v3-session-wait.test.ts src/rooms-s4-deadline.test.ts src/delivery`): 23 files, 403 tests passed.
- `sign-in-line.test.ts` and `session-gone.test.ts` 20 times in a row: 37 of 37 each time.
- Planted faults: each turns a named test red (`faults.log`, `mutants-fix1.mjs`).

## Opus probe S1 (real server, sign-in pool 3, 4 s a cell)
| One key's requests in the air | Newcomers served | Their wait | Another known person |
|---|---|---|---|
| 16 | 12 of 12 | 32-52 ms | all 200 |
| 40 (`/v1/account/status`) | 12 of 12 | 109-178 ms | all 200 |
| 40 (`/v1/friendships`) | 12 of 12 | 115-147 ms | all 200 |
| 100 | 10 of 10 (4 s ran out) | 354-472 ms | all 200 |

The one key got few or no 200 in three of the four cells. The probe counts every other status together, so a per-account limit (429) and the line (503) are not told apart. Without the line the reviewer measured newcomers at 5-35 ms, so a newcomer still waits longer under such a load.

## One flood window (known person, 3,000 a second, phones that stay, 30 s, with the line)
Person: **0 of 299 refused**, median 2 ms, p95 5 ms, worst 259 ms. Crowd refused 12,795 of 89,996 (14 %; 21 % in the run before the fix, a different run). Lookups 2,567 a second. Load 2.2-2.4 on 16 logical processors. Slot b only, so not with the computer to itself. `flood-numbers-fix1.json`. The two flood scripts got the new first line of `run` and a "with the line only" switch.

## Rules
One slip, told to the orchestrator: `python3 -I -` with an empty heredoc (no code, no effect). No dcg refusal, nothing deleted, nothing installed, no PR, no push to `main`. Own database `yaarian_t056sl_test` on 5433, dropped at the end.
