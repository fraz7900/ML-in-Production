# T-041 S4d: a call with one person in it ends after 30 seconds

Design: `t041-s4-rooms.md` sections 4, 5, 7, 8 (D-299, D-302, D-305, D-346, D-375). CRITICAL area (`rooms/**`).
No migration, no package, no `packages/shared` change.

## Two branches, stacked
1. `agent/T-041-s4d-occupancy` (on `aa65f224`): the loop `rooms/occupancy.ts`, the join check's one hook line, the log
   codes and the tests. Nothing starts the loop on this branch. 1383 changed lines, 1148 of them tests.
2. `agent/T-041-s4d-config` (on top): `CALL_OCCUPANCY_ENABLED`, `OCCUPANCY_PROVEN = false`, the start rule, the wiring in
   `app.ts`, the README paragraphs and their tests. 204 changed lines, 167 of them tests.

## What it does
Every 3 s it asks LiveKit who is in the room of each accepted call, eight at a time, with no database connection held.
A call with fewer than two people for 30 s is ended through `finishCall(..., "ended", "lost")`, after one read under the
call lock. An error or no answer is never "empty". A call past its deadline is left to `expireCall`.

## What starts the 30 s again
- The first arrival of each person: an allowed join of somebody whom the call has never seen, by itself, also when no
  answer of LiveKit ever shows them; or a look that shows them. An answer that was asked for before an arrival and does
  not show that person starts no wait.
- A look that shows two people.
- A new room.
- More than 10 s without an answer (and a restart of the server).

For somebody who was there before, an allowed join alone starts nothing. So somebody who comes back again and again for
less than 3 s does not reliably save the call, because each return can fall between two looks. Today the app ends the call
itself on a full drop (D-280), so this should hardly happen. **It must be decided before the app learns to rejoin.**

## No end while somebody may have arrived
- From the question of a look until its answer is noted, every allowed join marks the call, also of somebody whom the look
  before showed. After that, a join of somebody the answer did not show marks it. A marked call is not ended.
- The end rests on a question put at most 3 s earlier. Calls that may be due are asked last, the longest wait at the very
  end, so that the slow answers of other rooms do not make their picture too old. A wait that no answer has carried for
  10 s does not count for this order.

## Closing the server
The loop is stopped at the very start of `app.close()` (`preClose`), before the server drains its open requests: from then
on no new question and no new end starts, also not an end that was still waiting for the row. Only what is on its way is
awaited, in the teardown. An `onReady` hook that Fastify gave up on, and that goes on beside the close, does not start the
loop.

## How long a lone person waits
The wait counts from the arrival of the first short answer to the asking of the last question, with 250 ms of tolerance.
- At least 29.75 s of answers that were all seen.
- Usually 30 to 33 s after being alone began: up to 3 s until the first look, then the 11th look ends the call.
- One look more (33 to 36 s) if the first answer took over about 250 ms, the call's row is busy, or a join was allowed
  since the last look. This assumes LiveKit answers every look.

## Log lines (fixed codes, no ids)
`call_occupancy_failed` and `call_occupancy_slow`: at most once a minute each while the state lasts.
`call_occupancy_recovered` and `call_occupancy_slow_over`: once when a logged state is over. A new failure within a minute
of the last line is logged only if it still lasts when the minute is up. A pass without accepted calls changes neither
state, and neither does a pass that closing cut short without a failure. A call row that stayed locked for 2 s (a hang-up
or a join check holds it) logs **no line**: it says nothing about LiveKit, and the next pass tries again.

**Slow** is a pass of more than 9 s: passes start every 3 s and never two at once, so the next one comes 12 s after it,
past the 10 s a wait bears. A pass of more than 10 s also starts every wait again. Whether the pass has taken that long is
checked before each further end, so an end that was right can be followed by the warning.

## Left as they are
- **Slow clean-up.** Each end waits for the room's clean-up, so calls that are due together end one per pass: after a slow
  end the other looks are more than 3 s old and are left to the next pass. Measured with five such calls and a clean-up of
  4 s each: ended at 30, 36, 42, 48 and 54 s, no slow warning, no wait started again. A pass over 10 s needs slow
  questions and a slow clean-up together. To do after S3c is merged.
- **Many hanging rooms.** With 48 rooms whose list hangs, every pass is over 10 s and nothing is ended before the
  deadline. It fails toward "not ended"; M1 expects fewer than 50 calls.
- **Other timers at shutdown.** An `onReady` hook that goes on beside a close still starts the maintenance, notice and
  sweep timers, as before this change. Only the occupancy loop is held back here.
- **Absent room.** It is read as empty because ListParticipants answers 200 with an empty list (v1.14.1, noted in
  `media.ts`). If LiveKit answered "not found" instead, the loop would end nothing for that room.
- **Real LiveKit.** No run here (D-302): timing is unmeasured, and staging and production refuse the flag until the
  logged test.

## Merge note
S3c adds lines to `app.ts` where this wiring sits; keep both.

## Checks
- Upper branch: the `occupancy`, `config`, join, sweep, webhook, lock-site and scan files: 40 files passed and 1 skipped,
  866 tests passed and 7 skipped, 47 lock sites with 0 violations; typecheck, lint and `bash scripts/check.sh` passed.
- Lower branch: the same files without `config`: 37 files passed and 1 skipped, 739 tests passed and 7 skipped;
  typecheck, lint and `bash scripts/check.sh` passed.
- The tests of the start of a new wait, the order of the looks, the warning and the shutdown each turn red when their
  line is broken on purpose.
- Whole backend suite on the upper branch at `b04462af`, before later changes: 1641 passed, 10 skipped. Not run again.

## Size
The lower branch is over the 400-line rule. The orchestrator accepted it at 649 lines and asked for no third branch;
tests and code added since bring it to 1383.

## Dependency report
None.
