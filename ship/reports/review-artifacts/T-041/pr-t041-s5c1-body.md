# T-041 S5c1: a small loop ends every call that may not go on

## What it is for
Nobody ended a live call when the operator suspended or banned an account, set a restriction or switched practice calls
off: there is no route for it, only SQL. About 3 seconds after such a change, plus the time to work through the list, the
call now ends, as if the person concerned had hung up (D-364 (a), D-379). 51 calls took about 0.3 s of that. The loop is
also the safety net for S5c2, in which a block no longer waits for a held call row.

Design: `t041-s5-design.md`, revision 3, sections 2, 4, 5, 8 (tests 6, 7, 8, 10, 13) and 9.

## What changes
- `calls/must-end.ts` (new): own timer every 3 s on the maintenance pool, never two passes at once. One query lists at
  most 25 live calls that must end. For each: one transaction, `lock_timeout` 250 ms, `lockCall(…, live)`, the same query
  for that one id, then `endLiveCall(…, closeRoom: "later")`. A held row is no failure and comes again in the next pass.
- One pass reads one page after the other until a page is not full. The id only goes up, so a pass ends, and tries each
  call once. Nothing is kept between passes: each starts at the beginning. This differs from the design's "starts again
  at the end" across passes, which ended only 25 calls in 3 seconds (D-442).
- The query, first match wins: a block between exactly the caller and the callee, by the blocker; an account that is
  `closed` (`hangup`), or not `active` or not declared adult (`staff`); a restriction of that kind that is open or not yet
  over (`staff`); a practice call while its switch is off (`staff`, by nobody). If both people fit, the caller counts.
  It does not look at email, consent or friendship.
- An `open` or unknown kind is not ended by the switch line. It has no deadline, so the usual expiry ends it as `lost`.
- `app.ts`: the loop's stop is the first thing a close does. Its `preClose` hook is above `registerEvents`, whose own hook
  can wait on a hanging connection. A late `onReady` hook does not start the loop. There is no pass at startup.
- `logging.ts`: `call_must_end_failed`, at most once a minute while passes fail.
- `README.md`: a short section for the operator.
- No switch: the loop runs wherever maintenance runs. `lock-sites.ts` is unchanged, since the scans read all of `src`.
- `closed` is not an allowed account status yet (T-048). The tests drop that check in their own database; S5c3 tests it
  with the real migration.

## Gaps in S5a closed here
`later` for a ring that runs out between the look and the write; the default end cause `lost`; talk requests of the
blocker, with third people, already closed or stamped later than the block; a test name; the note
`docs/finish-on-ineligibility.md`, which now names D-379 and says how a suspension and a block end a call.

## Changed tests
| Test | Change |
|---|---|
| `calls-end.test.ts`, ring that runs out between look and write | runs for `now` and `later`, and checks what is queued |
| `calls-end.test.ts`, talk request of the pair | one case each; more cases added |
| `calls-kind.test.ts`, practice calls ended by time and by a block | name says `blocked`, not `lost` |
| `calls-end-races.test.ts` | the rounds are now shared with the loop; the block cases assert the same |
| `calls-must-end.test.ts`, 25 calls that fail | the 26th now ends in the same pass, not in the next one |

## What each new test proves
- `calls-must-end.test.ts`: each cause with the right person, on a ring (declined or cancelled) and on a practice call
  (stored cause and reason); calls that may go on stay; an `open` call is never `staff`; a cause that is gone, changed or
  moved to the other person under the locks counts as it is then; a held row and a failing call do not stop the others and
  are tried once in a pass; one pass ends 51 calls with one connection at a time; 25 failing calls do not keep a 26th out;
  with LiveKit silent a pass ends, also for a call whose time is over; a stop or a database that is down between two
  pages means no further call; a tick during a pass begins no second one.
- `calls-must-end-app.test.ts`: the app's own timer ends a call; failing passes log one code without ids, once a minute;
  no pass at startup; no pass after a close that waits on a hanging connection, or when Redis did not answer at startup.
- `calls-end-races.test.ts`: the loop beside a hang-up, an accept, the ring sweep, the clean-up pass, a third person's
  call, a block and the 30-second loop, 20 rounds each: one end, one event for each person, no deadlock. Beside a hang-up
  and beside a block, each order is also forced once: the test holds the call row, sees the two queue for it in the
  database, and the first one ends the call. For these four the loop's `lock_timeout` is lengthened.

The design's "missing email goes on" needs no case of its own: the accounts table has no email, and the loop's query
reads none.

## Breakages, each red once and then undone
Each line of the query removed (block, account, not adult, `closed`, restriction, its kind, its end time, an open end,
switch); the switch for every talk kind; ringing calls left out; the callee counted first; each pair of causes swapped;
the second query left out, or its person not used; no `lock_timeout`; a held row counted as a failure; the first failure
stops the pass; one page for each pass; the id moved only after a success; a call not awaited; no stop check, also between
pages; a list that fails taken as empty; two passes at once; a held row skipped by the loop's lock; rooms closed `now`;
the first expiry without `later`; a pass at startup; the stop behind the events hook; a late start not checked; failures
not logged; the warning not limited. For the S5a gaps: `later` left out of the second expiry, another default cause, and
four breakages of the talk request statement.

## Size
About 780 changed lines: about 125 code and doc, the rest tests. One branch.

## Base
`dfe0e94d` (S5a). `scripts/e2e-consent-call.ts` still waits for `ended` after a block here; S5b corrects it.

## Results
- Scripts: nothing in `projects/yaarian/scripts` is changed by the loop. The e2e server runs it, but the scripts make
  only friend calls and write no cause; their one block ends its call itself.
- `calls-must-end`, `calls-must-end-app`, `calls-end`, `calls-end-races`: 80 passed. `npm run typecheck`,
  `npm run lint`: clean.
- `bash scripts/check.sh`: 83 passed, 1 skipped.
- Full backend suite on `9750a987`, 3 workers, module cache off: 154 files, 153 passed and 1 skipped; 1835 tests
  passed, 10 skipped.
- `test:e2e` on `9750a987`: every step passes, with the one word at `e2e-consent-call.ts:225` set to `hangup` for the
  run only (not committed, see "Base").
- One pass over 51 accepted practice calls, local Postgres, load about 5: 318, 321 and 337 ms.
- Test 13, a measurement (not committed), made at `c7c03b5d`: no join stayed undecided, so the maintenance pool stays
  at 3. Its setup had 5 calls to end, fewer than one page, for which the loop does the same now.

## Test 13
Setup: the app with `maintenance: true` (its own maintenance pass, ring sweep, notice sweep and the must-end loop) on a
maintenance pool of 3; 5 calls with a block whose rows another connection holds for the whole run; 10 room clean-ups whose
close takes 6 s each, one after another; the 30-second loop driven beside it with its own clock, so that from its fifth
pass it tries to end the 5 held calls; one healthy join of a new call every 700 ms for 50 s, through `processInboxEvent` on
the same pool. LiveKit is a fake (room list 300 ms).

| Run | Load before | Load after | Joins | Undecided | Median | 95th | Longest |
|---|---|---|---|---|---|---|---|
| 1 | 1.21, 2.05, 2.61 | 2.31, 2.26, 2.64 | 70 allowed | 0 | 337 ms | 722 ms | 786 ms |
| 2 | 2.31, 2.26, 2.64 | 1.64, 2.07, 2.55 | 69 allowed | 0 | 343 ms | 675 ms | 818 ms |
| 3 | 1.64, 2.07, 2.55 | 0.86, 1.75, 2.41 | 68 allowed | 0 | 344 ms | 725 ms | 794 ms |

In each run: 80 lock timeouts of 250 ms (the must-end loop on the held rows), 20 of 2 s (the 30-second loop), 9 long
closes, nothing logged. A join's check waits 5 s at most. Not measured: a real LiveKit, the webhook's HTTP listener,
traffic on the other pools, more than one long clean-up at a time.

## Open, not in this slice
- `SKIP LOCKED` in the block and the 4-second rule: S5c2.
- The closing of an account ends the live call: S5c3, with T-048 S3a.
- A block that is stored while the room is not yet closed still answers 503 (older, D-365).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
