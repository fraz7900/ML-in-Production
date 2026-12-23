# T-041 S4d: a call with one person in it ends after 30 seconds

Design: `t041-s4-rooms.md` sections 4, 5, 7, 8 (D-299, D-302, D-305); fix 0 before review (D-346). CRITICAL area
(`rooms/**`). No migration, no package, no `packages/shared` change.

## Two branches, stacked
1. `agent/T-041-s4d-occupancy` (on `aa65f224`): the loop `rooms/occupancy.ts`, the join check's one hook line, the log
   codes and the tests. Nothing starts the loop on this branch. 789 changed lines, 608 of them tests.
2. `agent/T-041-s4d-config` (on top): `CALL_OCCUPANCY_ENABLED`, `OCCUPANCY_PROVEN = false`, the start rule, the wiring in
   `app.ts`, the README paragraph and their tests. 80 changed lines, 52 of them tests.

## What it does
Every 3 s it asks LiveKit who is in the room of each accepted call, eight at a time, with no database connection held.
A call with fewer than two people for 30 s is ended through `finishCall(..., "ended", "lost")`, after one read under the
call lock. An error or no answer is never "empty". A call past its deadline is left to `expireCall`.

## How long a lone person waits
The wait counts from the arrival of the first short answer to the asking of the last question, with 250 ms of tolerance.
- At least 29.75 s of answers that were all seen.
- Usually 30 to 33 s after being alone began: up to 3 s until the first look, then the 11th look ends the call.
- One look more (33 to 36 s) if the first answer took over about 250 ms, the call's row is busy, or a join was allowed
  since the last look. This assumes LiveKit answers every look.

## Log lines (fixed codes, no ids)
`call_occupancy_failed` and `call_occupancy_slow`: at most once a minute each while the state lasts.
`call_occupancy_recovered` and `call_occupancy_slow_over`: once when a logged state is over. A new failure within a minute
of the last line is logged only if it still lasts when the minute is up. A pass with no accepted call counts as working,
so `recovered` can appear without LiveKit having answered.

## Left as they are
- **Slow clean-up.** Each end waits for the room's clean-up. If many calls are due and LiveKit deletes slowly, the pass
  passes 10 s and every wait starts again. This fails toward "not ended". To do after S3c is merged.
- **Absent room.** It is read as empty because ListParticipants answers 200 with an empty list (v1.14.1, noted in
  `media.ts`). If LiveKit answered "not found" instead, the loop would end nothing for that room.
- **Real LiveKit.** No run here (D-302): timing is unmeasured, and staging and production refuse the flag until the
  logged test.

## Merge note
S3c adds lines to `app.ts` where this wiring sits; keep both.

## Checks
- Upper branch: the `occupancy`, `config`, join, sweep, lock-site and scan files, 33 files and 750 tests passed;
  typecheck, lint and `bash scripts/check.sh` passed.
- Lower branch: the same files, 32 files and 745 tests passed; typecheck, lint and `bash scripts/check.sh` passed.
- Whole backend suite on the upper branch before fix 0 (`b04462af`): 1641 passed, 10 skipped. Not run again.
- 17 mutants before the split and 8 of the fix each turned a test red.

## Size
The lower branch is over the 400-line rule. The orchestrator accepted this for 649 lines and asked for no third branch;
fix 0 has since added tests and code to 789.

## Dependency report
None.
