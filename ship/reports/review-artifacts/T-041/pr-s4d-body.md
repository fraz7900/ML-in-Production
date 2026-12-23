# T-041 S4d: a call with one person in it ends after 30 seconds

Design: `t041-s4-rooms.md` sections 4, 5, 7, 8 (D-299, D-302, D-305). CRITICAL area (`rooms/**`). No migration, no
package, no `packages/shared` change.

## Two branches, stacked
1. `agent/T-041-s4d-occupancy` (on `aa65f224`): the loop `rooms/occupancy.ts`, the join check's one hook line, the slow-pass
   log code and the tests. Nothing starts the loop on this branch. About 650 changed lines, 513 of them tests.
2. `agent/T-041-s4d-config` (on top): `CALL_OCCUPANCY_ENABLED`, `OCCUPANCY_PROVEN = false`, the start rule, the wiring in
   `app.ts` and their tests. About 75 changed lines.

## What it does
Every 3 s it asks LiveKit who is in the room of each accepted call, eight at a time, with no database connection held.
After 30 s of answers with fewer than two people it ends the call through `finishCall(..., "ended", "lost")`, after one
read under the call lock. An error or no answer is never "empty".

## Open points
- The 30 s run between the arrivals of two answers. A slow first answer only lengthens the wait; a slow last answer can
  make the observed time shorter by up to the 2 s request timeout. Stamping the last look when the question is sent would
  close this, but then the usual wait is one pass (3 s) longer.
- The loop writes `end_kind = 'lost'` for a practice call past its planned end if it gets there before the deadline sweep.
- Each end waits for the room's clean-up. If many calls are due and LiveKit deletes slowly, the pass passes 10 s and every
  wait starts again. This fails toward "not ended".
- A failed question or end gives one generic error line for each pass, as the room sweep does; it repeats every 3 s while
  LiveKit is unreachable. The slow-pass warning is not rate limited.
- An absent room is read as empty because ListParticipants answers 200 with an empty list (v1.14.1, noted in `media.ts`).
  If LiveKit answered "not found" instead, the loop would end nothing for that room. No real LiveKit run here (D-302).
- The backend README does not mention the flag yet.

## Checks
- Upper branch (`b04462af`): whole backend suite, 144 files passed and 1 skipped, 1641 tests passed and 10 skipped (4 workers,
  15 s timeouts); typecheck, lint and `bash scripts/check.sh` passed.
- Lower branch (`499c1b09`): lock-site and scan files, 21 files and 352 tests passed; typecheck, lint and the 28 loop tests passed.
- 17 mutants of the loop and the hook each turned a test red (run before the split).

## Size
The lower branch is over the 400-line rule: 649 lines, of them 513 tests. The orchestrator accepted this and asked for no
third branch.

## Dependency report
None.
