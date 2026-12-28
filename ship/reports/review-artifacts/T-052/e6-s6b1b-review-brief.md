# Review brief: T-052 E6 part 2, S6b1b (the words of the erasing loop)

You are a fresh reviewer; you did not write this. **Head** `d86c7b89e8165ce04684ef58d571b1c5d5140e6b`, **base** `cf54e45bb19a4022c61f72b0b3c443285bf66cb0` (S6b1a, reviewed: Opus PASS,
`e6-s6b1a-r1-opus/`). 264 added lines, 58 of them product code. Two commits in the middle (`18b147aa`, `ba0319e6`) take each other back: judge the sum.

**Read first** (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D; `e6-design.md` sections 5, 6, 8; `e6-s6b-brief.md`,
above all S6b1 point 5 (the words); `e6-s6b1a-r1-opus/result.json` (its three MINOR are closed here).

**What it is.** In the mode `all` (still refused at the start) the loop says `erase_late` for every kind of work that is late, and the new `erase_waits_for_room` when open room work
holds a due call for an hour. These words are how a human learns that something somebody asked to be erased is still there. Some tests that earlier reviews asked for.

**Decided:** the hour of `erase_waits_for_room` counts from when the room work was made or received; an idle minute of up to about 0.8 s at 50,000 friendships on a busy machine is accepted
for now; `off` and `chats` say exactly what they said.

## Try to break these
1. **Silence.** Any state in which something is left past its time and no word comes: every kind (chat, request, consents, calls, profile, bare row, last stamp), a kind held up behind
   another, a call held by room work of each of the three tables, a call that is held AND one that is not, an account held only by an invitation code, by a friendship that is still
   there, by a session; the clock waiting; one question failing; the word used up by another kind in the same minute.
2. **False alarm.** A word for something that is right as it is: a living pair, a request in its time, an account at day 28, a suspended account that nobody deleted, room work of a friendship that
   goes on, practice calls.
3. **The questions against the steps.** What the late questions ask and what the steps would do: the same conditions? Is there a row that is late for ever although no step may touch it?
4. **`roomWork` and `ready`** in `call-step.ts` are now made from one list: is `ready` the same condition as before, letter for letter in its meaning?
5. **The new tests** (1560, 1580, 1581, 1680, 1721): does each hold what its finding says? A different fault than the builder's for each. The stop test and the two-loops test: can they be red for a
   right program on a slow machine, or hang?
6. A stop while the five questions are asked; privacy of the words (no id, no number).
7. Six faults of your own.

**Run:** `src/safety/erase`, `src/logging*.test.ts`, `src/lock-sites*.test.ts`, every test that names `ERASE_LOG_WORDS`, typecheck, lint. I run the whole suite myself.

**Findings, form of the report, work rules:** as in `e6-s1-review-brief.md` from "**Findings:**" on; answers to 1 to 7. A new log file name written out each time; no variable in a
redirect; no loops with log names.
