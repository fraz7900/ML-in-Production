# T-041 S4d: a call with one person in it ends after 30 seconds

Design: `t041-s4-rooms.md` sections 4, 5, 7, 8 (D-299, D-302, D-305, D-346, D-375, D-385). CRITICAL area (`rooms/**`).
No migration, no package, no `packages/shared` change. The loop's switch is off.

## Two branches, stacked
1. `agent/T-041-s4d-occupancy` (on `aa65f224`, head `19377682`): the loop `rooms/occupancy.ts`, the join check's one hook
   line, the log codes and the tests. Nothing starts the loop on this branch. 1466 changed lines, 1223 of them tests.
2. `agent/T-041-s4d-config` (on top, head `caa0299e`): `CALL_OCCUPANCY_ENABLED`, `OCCUPANCY_PROVEN = false`, the start
   rule, the wiring in `app.ts`, no pass at the start, the README paragraphs and their tests. 283 changed lines, 239 of
   them tests.

## What it does
Every 3 s it asks LiveKit who is in the room of each accepted call, eight at a time, with no database connection held.
The first look comes 3 s after the server started. A call with fewer than two people for 30 s is ended through
`finishCall(..., "ended", "lost")`, after one read under the call lock. An error or no answer is never "empty". A call
past its deadline is left to `expireCall`.

## What starts the 30 s again
- The first arrival of each person: an allowed join of somebody whom the call has never seen, by itself, also when no
  answer of LiveKit ever shows them; or a look that shows them. An answer that was asked for before an arrival and does
  not show that person starts no wait.
- A look that shows two people.
- A new room.
- More than 10 s without an answer (and a restart of the server).

Whoever was allowed in before the call's first look counts as having arrived, so their next visit is a return. This is
kept until the first look takes it over, or until a pass no longer finds the call accepted. A pass drops only what was
there before it read the calls, so an arrival during that read is kept.

For somebody who was there before, an allowed join alone starts nothing. So a return of less than 3 s, or of up to about
10 s while LiveKit does not answer, can fall between two answers and then does not save the call, also when it happens
again and again. Today the app ends the call itself on a full drop (D-280), so this should hardly happen. **It must be
decided before the app learns to rejoin.**

## No end while somebody may have arrived
- From the question of a look until its answer is noted, every allowed join marks the call, also of somebody whom the look
  before showed. After that, a join of somebody the answer did not show marks it. A marked call is not ended.
- The end rests on a question put at most 3 s earlier. Calls that may be due are asked last, the longest wait at the very
  end, so that the slow answers of other rooms do not make their picture too old. A wait that no answer has carried for
  10 s does not count for this order.

## Closing the server
Stopping the loop is the first thing a close does: its `preClose` hook is registered before the events' hook, which can
wait on a database connection, and before the server drains its open requests. From then on no new question and no new
end starts, also not an end that was still waiting for the row. Only what is on its way is awaited, in the teardown.

`close()` waits for a running `onReady` hook, so a close during the start reaches `preClose` only after the loop was
started. That is why there is no pass at the start: the loop is stopped before its first pass is due. An `onReady` hook
that Fastify gave up on, and that goes on beside the close, does not start the loop. The hook that starts the loop is the
only `onReady` hook, and nothing in it waits after the start.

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

## Existing tests changed
Old rule: a pass at the start of the loop. New rule: the first pass 3 s after it. No assertion changed; only the clock
is moved on.
- `occupancy-start.test.ts`, "the app asks LiveKit about accepted calls when the flag is on, and nothing once it is
  closed": 3 s before the first question is expected.
- `occupancy-start.test.ts`, "closing stops the loop at once, not only after the sweep has finished": the same.
- `occupancy-start.test.ts`, "closing stops the loop before the server drains its open requests": the same.
- `occupancy.test.ts`, "closing with 48 hanging rooms asks no more and waits only for the eight answers on their way":
  3010 ms instead of 10 ms before the close.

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

## Open points
- **A room replaced before the first look.** An arrival before the first look is not tied to a room. If somebody was
  allowed into the old room and the call's room is replaced before that look, their first entry into the new room counts
  as a return and gives no new 30 s. The call then ends about 30 to 33 s after the first look at the new room, unless both
  are in it by then, however late that person came in. Tried with the real loop and a virtual clock: entering at 28 s, the
  call ends at 30 s, 2 s later; somebody never seen before would have kept it open until 60 s. It needs the replacement
  within the time before the first look, normally about 3 s, longer while LiveKit answers nothing.

## Merge note
S3c adds lines to `app.ts` where this wiring sits; keep both.

## Checks
- Upper branch at `caa0299e`: the app, config, delivery, join, lock-site, occupancy, sweep, webhook and `pr1*` files:
  970 tests passed and 7 skipped; typecheck, lint and `bash scripts/check.sh` passed.
- Lower branch at `19377682`: the same files without `config`: 71 files passed and 1 skipped, 839 tests passed and 7
  skipped; typecheck, lint and `bash scripts/check.sh` passed.
- The new tests for the return after a visit, the forgetting, the stop at close and the first pass turn red when their
  line is broken on purpose. "By the person who stays" and "a first arrival after the first look" are controls and pass
  without the fix too.
- Random schedules around the real loop, with virtual time (3000 runs): no end before 29.75 s of answers; without errors
  or slow answers, no end later than 33.2 s after being alone began.
- Upper branch at `caa0299e`, once each: the full backend suite, 145 files passed and 1 skipped, 1703 tests passed and
  10 skipped, 47 lock sites with 0 violations; `npm run test:e2e` passed. Neither was run on the lower branch alone.

## Size
The lower branch is over the 400-line rule. The orchestrator accepted it at 649 lines and asked for no third branch;
tests and code added since bring it to 1466.

## Dependency report
None.
