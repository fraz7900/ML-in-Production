# T-041 S4d: a call with one person in it ends after 30 seconds

Design: `t041-s4-rooms.md` sections 4, 5, 7, 8 (D-299, D-302, D-305); fix 0 before review (D-346); fix pass 1 after the
first Opus review (F-T-041-841 to 848). CRITICAL area (`rooms/**`). No migration, no package, no `packages/shared` change.

## Two branches, stacked
1. `agent/T-041-s4d-occupancy` (on `aa65f224`): the loop `rooms/occupancy.ts`, the join check's one hook line, the log
   codes and the tests. Nothing starts the loop on this branch. 1102 changed lines, 896 of them tests.
2. `agent/T-041-s4d-config` (on top): `CALL_OCCUPANCY_ENABLED`, `OCCUPANCY_PROVEN = false`, the start rule, the wiring in
   `app.ts`, the README paragraphs and their tests. 131 changed lines, 99 of them tests.

## What it does
Every 3 s it asks LiveKit who is in the room of each accepted call, eight at a time, with no database connection held.
A call with fewer than two people for 30 s is ended through `finishCall(..., "ended", "lost")`, after one read under the
call lock. An error or no answer is never "empty". A call past its deadline is left to `expireCall`.

No end while somebody may have arrived:
- From the question of a look until its answer is noted, every allowed join marks the call, also of somebody whom the
  look before showed (841). After that, a join of somebody the answer did not show marks it. A marked call is not ended.
- The end rests on a question put at most 3 s earlier (842). Calls that may be due are asked last, so that the slow
  answers of other rooms do not make their picture too old in every pass.
- When the server closes, no new question and no new end starts, also not an end that was still waiting for the row. Only
  what is on its way is awaited. The app stops the loop first and waits for it later (844).

## How long a lone person waits
The wait counts from the arrival of the first short answer to the asking of the last question, with 250 ms of tolerance.
- At least 29.75 s of answers that were all seen.
- Usually 30 to 33 s after being alone began: up to 3 s until the first look, then the 11th look ends the call.
- One look more (33 to 36 s) if the first answer took over about 250 ms, the call's row is busy, or a join was allowed
  since the last look. This assumes LiveKit answers every look.

## Somebody who comes back again and again (843)
Only a look that sees two people starts the wait again; an allowed join alone does not. So somebody who comes back again
and again for less than 3 s does not reliably save the call. The reviewer's simulation (one person always there, the other
back again and again, LiveKit answering every look): back 1 s in about every 5 s, 55% of calls ended within 2 minutes;
2 s in 10, 27%; 3 s in 10, none within 10 minutes. Today the app ends the call itself on a full drop (D-280), so this
should hardly happen. **It must be decided before the app learns to rejoin.**

## Log lines (fixed codes, no ids)
`call_occupancy_failed` and `call_occupancy_slow`: at most once a minute each while the state lasts.
`call_occupancy_recovered` and `call_occupancy_slow_over`: once when a logged state is over. A new failure within a minute
of the last line is logged only if it still lasts when the minute is up. A pass without accepted calls changes neither
state, and neither does a pass that closing cut short without a failure (846). A call row that stayed locked for 2 s (a
hang-up or a join check holds it) logs **no line**: it says nothing about LiveKit, and the next pass tries again.

## Left as they are
- **Slow clean-up.** Each end waits for the room's clean-up, so calls that are due together end one per pass: after a slow
  end the other looks are more than 3 s old and are left to the next pass. Measured with five such calls and a clean-up of
  4 s each: ended at 30, 36, 42, 48 and 54 s, no slow warning, no wait started again. A pass over 10 s, which does start
  every wait again, needs slow questions and a slow clean-up together. To do after S3c is merged.
- **Many hanging rooms.** With 48 rooms whose list hangs, every pass is over 10 s and nothing is ended before the
  deadline. It fails toward "not ended"; M1 expects fewer than 50 calls.
- **Absent room.** It is read as empty because ListParticipants answers 200 with an empty list (v1.14.1, noted in
  `media.ts`). If LiveKit answered "not found" instead, the loop would end nothing for that room.
- **Real LiveKit.** No run here (D-302): timing is unmeasured, and staging and production refuse the flag until the
  logged test.

## Merge note
S3c adds lines to `app.ts` where this wiring sits; keep both.

## Checks
- Upper branch: the `occupancy`, `config`, join, sweep, webhook, lock-site and scan files: 39 files passed and 1 skipped,
  849 tests passed and 7 skipped, 47 lock sites with 0 violations; typecheck, lint and `bash scripts/check.sh` passed.
- Lower branch: the same files without `config`: 36 files passed and 1 skipped, 725 tests passed and 7 skipped; after a
  last type fix in one test the loop's file again, 60 passed; typecheck, lint and `bash scripts/check.sh` passed.
- Fix pass 1: the reproductions were committed first, 7 tests red (`30da3feb`). The reviewer's two test files, run from a
  copy on the fixed loop: 13 passed. 15 mutants of the loop and 2 of the wiring each turned a test red.
- Whole backend suite on the upper branch before fix 0 (`b04462af`): 1641 passed, 10 skipped. Not run again.

## Size
The lower branch is over the 400-line rule. The orchestrator accepted it at 649 lines and asked for no third branch;
fix 0 and fix pass 1 have since added tests and code, to 1102.

## Dependency report
None.


## Before the merge (orchestrator)
- Loop d6e9ed55 and config 8a3c91e3: fresh Opus PASS (two rounds, one fix pass). A random simulation ended 226,882 calls in virtual time, none with two people known to the server and none early; the control without the repair of F-T-041-841 had 22 wrong ends. Astra: see the ledger.
- Open, all MINOR, to be closed before the flag may be switched on: 881 (about 15 rooms that hang can keep an empty call beside them open until its deadline), 882 (a pass of 9 to 10 s ends nothing and logs nothing), 883 (the README also has to name the other things that start the wait again: a first arrival, a new room, more than 10 s without an answer).
- The logged test with a real LiveKit must measure whether it lists a person by the time their join is allowed; the repair of 841 relies on it.
