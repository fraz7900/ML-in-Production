# T-041 S5a: one way to end a call, and a block uses it

## What it is for
When one person blocks the other during a call, the call ends, and the other person gets what an ordinary end gives: the
same events in the same order, the same state, the same replies (D-345). Before, a block ended every live call as `ended`,
which nothing else did at that moment.

Design: `t041-s5-design.md`, revision 3, sections 1 to 5, 8 and 9: "A block ends a call by the code a person uses to end
it. One new function, `endLiveCall` in `calls/end.ts`, serves hang-up, cancel, decline and block." For staff causes: "as if
the person concerned had hung up, cancelled or declined; `end_kind` stays `staff`" (D-379, which changes D-054). So there is
one rule for every cause and no `STAFF_END` switch: `by` is the person whose act or account ends the call.

## What changes
- `calls/end.ts` (new): `endLiveCall(…, { cause, by, closeRoom })`. Expiry first. An accepted call ends with `hangup` when
  there is a `by`, else with `ended`. A ring becomes `declined` (`by` is the callee), `cancelled` (the caller) or `ended`
  (nobody, such as a kind that is switched off).
- `calls/routes.ts`: hang-up, decline and cancel go through it, so there is one writer of each ending. `finishCall` and
  `expireCall` take `closeRoom` (`now` closes the room behind the commit, `later` only records it). A ring that runs out
  under a request still answers 409 `ring_expired`.
- `safety/routes.ts`: the block uses it with cause `blocked`. Open talk requests of the pair end first (`withdrawn_block`,
  or `expired` when their time is over). The live call's row is read as before; skipping a held row is S5c2.
- `docs/finish-on-ineligibility.md`: a note that S5 replaces sections 1.1, 1.2 and 4.
- `calls/end.ts` and `calls/routes.ts` import each other; both take only functions and types (one comment at each import).
  `finishCall` stays in `routes.ts`, where a scanner test edits its SQL.
- `lock-sites.ts` is unchanged: the scans read every `.ts` file under `src`.

One wanted difference (design row 23, D-363): with an open friend request between two practice partners, the block also
ends the request, so the other person sees it `cancelled` or `declined` at the same moment. The twin test writes it down.

## Changed tests (no assertion removed)
| Test | Old rule | New rule | Reason |
|---|---|---|---|
| `backend.test.ts`, the `call.ended` after a block | reason `ended` | reason `hangup` | a block ends like a hang-up (D-345; design section 3, row 1) |
| `calls-kind.test.ts`, a blocked practice call | `end_kind` `lost` | `end_kind` `blocked` | design section 2; only the database knows it |
| `pair-lock.test.ts` [161.4], a ring that the callee blocks | state `ended` | state `declined` | by who blocked (D-345; design section 2) |

## What each new test proves
- `calls-end-twin.test.ts`: two fresh pairs, one ended by the ordinary act and one by a block. Everything the other person
  gets is compared as a whole: events and pushes in order, then `GET`, each of the four actions and a report. Six cases
  (ringing in both directions, friend call and practice call from both sides), row 23 in both directions, and a ring that
  runs out at the moment of a block against one that runs out by itself, from both sides. S5b adds the token request.
- `calls-end.test.ts`: the staff cause by each person and by nobody; when a room is closed behind the commit; a ring that
  runs out between the look and the write (the function, and `cancel`/`decline` through the route); what a block records
  for each state of a call; the talk requests.
- `calls-end-races.test.ts`: a block beside a hang-up, an accept, the ring sweep, the clean-up pass and a third person's
  call, 20 rounds each: one end, one event for each person, no deadlock. The deadlock counter is first checked on a
  deadlock made on purpose. The loop and the closing join with S5c1.

Design test 3 on a ring alone does not catch the breakage "`expireCall` left out": the guarded write misses and the second
expiry gives the same result. The accepted call that is past its time catches it.

## Breakages, each red once and then undone
| Breakage | Red test |
|---|---|
| a block sends reason `ended` | twin, the four accepted cases and both row 23 cases |
| a block swaps `cancelled` and `declined` | twin, both ringing cases |
| a block sets a ring to `ended` | twin, both ringing cases |
| the cause is left out in a block | a block on a practice call |
| a staff cause counts the person concerned as nobody | staff cases with a person concerned |
| nobody concerned counts as the caller | staff case, ringing, nobody |
| `expireCall` left out | a block on a call past its end |
| the route replies with the expired row | `cancel` and `decline` of a ring that runs out |
| expiry ignores `closeRoom` | `closeRoom`, run-out ring and call past its end |
| talk requests are left open | the talk request test |

The deadlock counter is checked inside test 10 itself.

## Size
About 560 changed lines: about 100 code and doc, the rest tests.

One branch although it is over 480 lines: the code and its proof belong together, and S5b uses the shared
helper `test-call-ends.ts`.

## Base
`34f9a1d9` (S4d) with merges of `2dbed28d` (S3c), `b006ea5a` (S4b) and `b04c2728` (S5-0). Conflicts: `app.ts` (both the
ring sweep's timer and the loop's `preClose` kept) and `logging.ts` (both sides' codes and methods kept).

## Results
- New tests red on the code before the change (twin: all 10 cases).
- Merged head before S5a: occupancy, sweep, rooms-kind, join, `calls-kind` and `backend.test.ts`: 15 files, 472 passed.
- With S5a, calls, `backend.test.ts`, pair-lock, occupancy, join, sweep, rooms, scans and consent files: 57 files,
  1087 passed, 1 failed (the `pair-lock` assertion above, then updated). After that update and the D-379 change: all
  `calls*` files and `pair-lock`, 10 files, 95 passed.
- `npm run typecheck`, `npm run lint`: clean.
- Full backend suite on `dfe0e94d`, 3 workers: 152 files, 151 passed and 1 skipped; 1780 tests passed, 10 skipped.
- `bash scripts/check.sh`: 83 passed, 1 skipped.

## Open, not in this slice
- A block that is stored while the room is not yet closed still answers 503 (an older fault with its own item, D-365).
- `closeRoom: "later"` and the cause `staff` have no caller yet; the loop of S5c1 is the first.
- An ended talk request sends no event yet; S6 adds it.
- Token request and accept are S5b.
