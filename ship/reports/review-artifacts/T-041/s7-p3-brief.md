# T-041 S7 P3: the asker's state machine (pure, nothing is shown)

Yaarian is a friends-first calling app. One person asks another for a practice call and waits; the other may say yes, "not now" or nothing. This slice is the thinking part of the asker's app: one pure function, no timer, no network, no screen.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-041/t041-s7-screens-design.md`: sections 1.1, **2.1 whole**, 2.3, 3 (table "Meeting", rows about A), 5, 6 row P3, 6.1 rows P3; `t041-s6-design.md` section 3; `pr-t041-s7-p1-body.md`; D-477, D-478 in `ship/decisions.md`. In the code: `apps/mobile/src/practice/practiceApi.ts` (`PracticeFailure`), `calls/callReads.ts` and `calls/CallController.ts` for the style of the app.

**Branch:** new `agent/T-041-s7-p3-askers-machine` from `24c032f8` (final head of P1), in the folder that my message names. `npm run build:shared` in `projects/yaarian` first.

1. New `practice/askMachine.ts`: `next(state, input) -> { state, effects }`, new objects, nothing changed in place. Phases, inputs, effects and rules 1 to 12 as in section 2.1.
2. The failures come in as `PracticeFailure`. `unreadable` (a success that could not be read) means: the request may exist, so read the list; never a new key, never "not sent".
3. **Question 16 is open** (what happens when the asker leaves the app for a moment). Build a, the request stays open, in one place that is easy to change, and name that place in the text.
4. Tests: the rows P3 in 6.1, and for every rule 1 to 12 one test and one deliberate fault that turns it red. A small table test over sequences in every order (event, reply, read) for rule 7.

If it is clearer in two files (sending; waiting and leaving), do so. About 350 lines, half tests; past 400 stop and show me the cut (I expect: sending and waiting first, leaving and conflicts second). Count before you write the last tests. No change outside `practice/` and the tests. The switches of T-039 and `PRACTICE_SCREENS_ENABLED` are not touched. `surface.test.ts` first.

**If plan and code contradict each other, or a rule leaves a case open, stop and show me.** Checks, commands (no heredoc at all, also not for appending), text (`data/pr-t041-s7-p3-body.md`) and finish as in `s7-p1-brief.md`.
